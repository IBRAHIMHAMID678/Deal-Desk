from __future__ import annotations

import asyncio
import ipaddress
import logging
import re
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

try:
    from curl_cffi import requests as curl_requests
except Exception:  # pragma: no cover
    curl_requests = None

logger = logging.getLogger(__name__)

TARGET_PATH_HINTS = ("pricing", "services", "platform", "solutions", "features", "about", "healthcare", "contact")

CHALLENGE_MARKERS = (
    "attention required! | cloudflare",
    "cf-browser-verification",
    "just a moment...",
    "enable javascript and cookies to continue",
    "access denied",
    "verify you are human",
)


def normalize_url(raw_url: str) -> Tuple[Optional[str], Optional[str]]:
    """Normalizes URL and blocks unsafe local/SSRF targets."""
    u = (raw_url or "").strip()
    if not u:
        return None, "Empty URL"
    if not u.startswith(("http://", "https://")):
        u = f"https://{u}"
    parsed = urlparse(u)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None, f"Invalid URL: {raw_url}"
    host = (parsed.hostname or "").lower()
    if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
        return None, "Localhost targets are blocked for security"
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local:
            return None, "Private IP targets are blocked for security"
    except ValueError:
        pass
    return u, None


def _table_to_markdown(table_tag) -> str:
    rows: List[List[str]] = []
    headers: List[str] = []
    thead = table_tag.find("thead")
    if thead:
        headers = [re.sub(r"\s+", " ", th.get_text(" ", strip=True)) for th in thead.find_all(["th", "td"])]
    trs = table_tag.find_all("tr")
    start = 0
    if not headers and trs:
        headers = [re.sub(r"\s+", " ", th.get_text(" ", strip=True)) for th in trs[0].find_all(["th", "td"])]
        start = 1
    for tr in trs[start:]:
        cols = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)) for td in tr.find_all(["td", "th"])]
        if any(cols):
            rows.append(cols)
    if not headers and not rows:
        return ""
    max_cols = max([len(headers)] + [len(r) for r in rows])
    if max_cols == 0:
        return ""
    while len(headers) < max_cols:
        headers.append(f"Col {len(headers)+1}")
    lines = [
        "| " + " | ".join(headers) + " |",
        "| " + " | ".join(["---"] * max_cols) + " |",
    ]
    for r in rows:
        while len(r) < max_cols:
            r.append("")
        lines.append("| " + " | ".join(r[:max_cols]) + " |")
    return "\n" + "\n".join(lines) + "\n"


def _looks_blocked(html: str, status_code: int) -> bool:
    if status_code in (401, 403, 429, 503):
        return True
    low = (html or "")[:4000].lower()
    return any(m in low for m in CHALLENGE_MARKERS)


def parse_html_to_markdown(html_content: str, url: str, max_chars: int = 4500) -> Dict[str, Any]:
    soup = BeautifulSoup(html_content or "", "html.parser")
    title = soup.title.string.strip() if soup.title and soup.title.string else ""
    meta_desc = ""
    md_tag = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
    if md_tag and md_tag.get("content"):
        meta_desc = str(md_tag["content"]).strip()

    # Collect high-signal internal links before stripping nav/footer
    parsed_base = urlparse(url)
    candidate_links: List[str] = []
    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        full = urljoin(url, href)
        p = urlparse(full)
        if p.netloc != parsed_base.netloc:
            continue
        path_low = p.path.lower()
        if any(h in path_low for h in TARGET_PATH_HINTS):
            clean = f"{p.scheme}://{p.netloc}{p.path}".rstrip("/") + ("/" if p.path.endswith("/") else "")
            if clean not in candidate_links and clean.rstrip("/") != url.rstrip("/"):
                candidate_links.append(clean)

    for tag in soup(["script", "style", "noscript", "svg", "iframe", "header", "nav", "footer"]):
        tag.decompose()
    for junk in soup.find_all(class_=re.compile(r"(cookie|consent|modal|popup|banner)", re.I)):
        junk.decompose()

    for tbl in soup.find_all("table"):
        md_tbl = _table_to_markdown(tbl)
        if md_tbl.strip():
            p = soup.new_tag("p")
            p.string = md_tbl
            tbl.replace_with(p)
        else:
            tbl.decompose()

    lines: List[str] = []
    seen_lines = set()
    for el in soup.find_all(["h1", "h2", "h3", "h4", "p", "li"]):
        txt = re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip()
        if len(txt) < 4 or txt in seen_lines:
            continue
        seen_lines.add(txt)
        if el.name.startswith("h"):
            lines.append(f"\n## {txt}")
        elif el.name == "li":
            lines.append(f"- {txt}")
        else:
            lines.append(txt)

    body_text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    return {
        "url": url,
        "title": title,
        "meta_description": meta_desc,
        "text": body_text[:max_chars],
        "raw_text_len": len(body_text),
        "discovered_links": candidate_links[:6],
    }


def _sync_curl_cffi_get(url: str, timeout: float = 5.0) -> Tuple[Optional[str], int, Optional[str]]:
    if curl_requests is None:
        return None, 0, "curl_cffi_unavailable"
    headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Upgrade-Insecure-Requests": "1",
    }
    try:
        resp = curl_requests.get(url, headers=headers, impersonate="chrome", timeout=timeout, allow_redirects=True)
        return resp.text, int(resp.status_code), None
    except Exception as exc:
        return None, 0, f"{type(exc).__name__}: {str(exc)[:120]}"


async def _fetch_via_curl_cffi(url: str, timeout: float = 5.0) -> Tuple[Optional[str], int, Optional[str]]:
    return await asyncio.to_thread(_sync_curl_cffi_get, url, timeout)


async def _fetch_via_httpx(url: str, timeout: float = 10.0) -> Tuple[Optional[str], int, Optional[str]]:
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }
    try:
        async with httpx.AsyncClient(headers=headers, timeout=timeout, follow_redirects=True) as client:
            resp = await client.get(url)
            return resp.text, resp.status_code, None
    except Exception as exc:
        return None, 0, f"{type(exc).__name__}: {str(exc)[:120]}"


async def _fetch_via_jina_reader(url: str, timeout: float = 12.0) -> Tuple[Optional[str], int, Optional[str]]:
    """Fallback for JS-heavy SPAs or soft 403s using r.jina.ai reader."""
    try:
        reader_url = f"https://r.jina.ai/{url}"
        async with httpx.AsyncClient(
            headers={"Accept": "text/plain", "User-Agent": "Mozilla/5.0"},
            timeout=timeout,
            follow_redirects=True,
        ) as client:
            resp = await client.get(reader_url)
            if resp.status_code == 200 and len(resp.text.strip()) > 150:
                return resp.text.strip(), 200, None
            return None, resp.status_code, f"jina_http_{resp.status_code}"
    except Exception as exc:
        return None, 0, f"jina_{type(exc).__name__}: {str(exc)[:100]}"


async def fetch_single_page(url: str) -> Dict[str, Any]:
    """Fetches one URL with Chrome TLS impersonation -> httpx -> Jina fallback."""
    html, status, err = await _fetch_via_curl_cffi(url)
    method = "curl_cffi_chrome"

    if html is None and err == "curl_cffi_unavailable":
        html, status, err = await _fetch_via_httpx(url)
        method = "httpx"

    blocked = _looks_blocked(html or "", status)
    parsed = parse_html_to_markdown(html or "", url) if html and not blocked else None

    # Fallback to Jina Reader if blocked, timed out, or thin JS SPA shell
    if blocked or err or not parsed or parsed["raw_text_len"] < 250:
        jina_text, jina_status, jina_err = await _fetch_via_jina_reader(url, timeout=8.0)
        if jina_text and not _looks_blocked(jina_text, jina_status):
            return {
                "url": url,
                "status": "ok",
                "method": "jina_reader_fallback",
                "http_status": jina_status,
                "title": parsed["title"] if parsed else url,
                "meta_description": parsed["meta_description"] if parsed else "",
                "text": jina_text[:4500],
                "discovered_links": parsed["discovered_links"] if parsed else [],
                "error": None,
            }
        if blocked:
            return {
                "url": url,
                "status": "blocked",
                "method": method,
                "http_status": status,
                "title": "",
                "meta_description": "",
                "text": "",
                "discovered_links": [],
                "error": f"Blocked by target site (HTTP {status or 'challenge'}); fallback failed ({jina_err})",
            }
        if err:
            return {
                "url": url,
                "status": "error",
                "method": method,
                "http_status": status,
                "title": "",
                "meta_description": "",
                "text": "",
                "discovered_links": [],
                "error": err,
            }

    return {
        "url": url,
        "status": "ok",
        "method": method,
        "http_status": status,
        "title": parsed["title"] if parsed else "",
        "meta_description": parsed["meta_description"] if parsed else "",
        "text": parsed["text"] if parsed else "",
        "discovered_links": parsed["discovered_links"] if parsed else [],
        "error": None,
    }


async def crawl_prospect_site(raw_url: str, max_pages: int = 4) -> Dict[str, Any]:
    """Crawls the entry URL plus up to 3 high-signal internal pages in parallel."""
    url, norm_err = normalize_url(raw_url)
    if norm_err or not url:
        return {
            "base_url": raw_url,
            "overall_status": "error",
            "error": norm_err or "Invalid URL",
            "pages": [],
        }

    entry = await fetch_single_page(url)
    pages = [entry]

    if entry["status"] == "ok":
        parsed = urlparse(url)
        root_url = f"{parsed.scheme}://{parsed.netloc}/"
        extra_urls: List[str] = []
        if root_url.rstrip("/") != url.rstrip("/"):
            extra_urls.append(root_url)
        for link in entry.get("discovered_links", []):
            if link not in extra_urls and link.rstrip("/") != url.rstrip("/"):
                extra_urls.append(link)
        targets = extra_urls[: max(0, max_pages - 1)]
        if targets:
            sub_pages = await asyncio.gather(*(fetch_single_page(t) for t in targets))
            pages.extend(sub_pages)

    ok_pages = [p for p in pages if p["status"] == "ok" and len(p.get("text", "")) > 80]
    blocked_pages = [p for p in pages if p["status"] == "blocked"]

    if ok_pages:
        overall = "ok"
    elif blocked_pages:
        overall = "blocked"
    else:
        overall = "error"

    return {
        "base_url": url,
        "overall_status": overall,
        "pages_fetched": len(ok_pages),
        "pages_blocked": len(blocked_pages),
        "pages": [
            {
                "url": p["url"],
                "status": p["status"],
                "method": p["method"],
                "http_status": p["http_status"],
                "title": p["title"],
                "meta_description": p["meta_description"],
                "text": p["text"],
                "error": p["error"],
            }
            for p in pages
        ],
    }
