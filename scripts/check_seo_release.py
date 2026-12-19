"""Read-only release smoke test. Prints locale codes and check results, never story URLs or text."""

import argparse
import concurrent.futures
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as xml
from html.parser import HTMLParser
from pathlib import Path

NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
XHTML = "{http://www.w3.org/1999/xhtml}"
CATALOG = Path(__file__).resolve().parents[1] / "spec" / "catalog.json"
TIMEOUT = 15


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Page(HTMLParser):
    def __init__(self, document):
        super().__init__()
        self.lang = None
        self.canonical = []
        self.alternates = []
        self.topic_links = set()
        self.has_structured_data = False
        self.meta = {}
        self.has_story_body = False
        self.empty_feed = False
        self.has_fiction = False
        self.feed(document)

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag == "html":
            self.lang = attr.get("lang")
        if tag == "link" and attr.get("rel") == "canonical":
            self.canonical.append(attr.get("href"))
        if tag == "link" and attr.get("rel") == "alternate" and "hreflang" in attr:
            self.alternates.append((attr.get("hreflang"), attr.get("href")))
        if tag == "script" and attr.get("type") == "application/ld+json":
            self.has_structured_data = True
        if tag == "meta":
            key = attr.get("name") or attr.get("property")
            if key:
                self.meta.setdefault(key.lower(), []).append(attr.get("content") or "")
        if tag == "div" and "confession-body" in (attr.get("class") or "").split():
            self.has_story_body = True
        if tag == "div" and "empty-state" in (attr.get("class") or "").split():
            self.empty_feed = True
        if tag == "a" and (attr.get("href") or "").endswith("/fiction"):
            self.has_fiction = True
        if tag == "a" and "/topics/" in (attr.get("href") or ""):
            self.topic_links.add(attr["href"])


def fetch(url, label):
    request = urllib.request.Request(url, headers={"User-Agent": "Lavbe release SEO verification"})
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=TIMEOUT) as response:
            require(response.status == 200, f"{label} expected HTTP 200")
            return response.read().decode("utf-8-sig"), response.headers
    except urllib.error.HTTPError as exc:
        raise ValueError(f"{label} HTTP {exc.code}") from None
    except (OSError, UnicodeError):
        raise ValueError(f"{label} unreadable") from None


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sitemap(url, root, label):
    body, headers = fetch(url, label)
    require(headers.get_content_type() in {"application/xml", "text/xml"}, f"{label} wrong media type")
    try:
        tree = xml.fromstring(body)
    except xml.ParseError:
        raise ValueError(f"{label} invalid XML") from None
    require(tree.tag == NS + root, f"{label} wrong XML root")
    return tree


def check_page(url, code, label, allow_empty=False):
    body, headers = fetch(url, label)
    require(headers.get_content_type() == "text/html", f"{label} wrong media type")
    page = Page(body)
    require(page.lang == code, f"{label} incorrect HTML language")
    require(page.canonical == [url], f"{label} incorrect canonical")
    robots = headers.get_all("X-Robots-Tag", []) + page.meta.get("robots", []) + page.meta.get("googlebot", [])
    if allow_empty and page.empty_feed:
        require("noindex,follow" in robots and not page.alternates, "empty feed discovery mismatch")
    else:
        require(not re.search(r"\b(?:noindex|none)\b", " ".join(robots), re.I), f"{label} noindex present")
    require(len(page.meta.get("description", [])) == 1 and page.meta["description"][0].strip(),
            f"{label} missing or duplicate meta description")
    return page


def check_subtopic(base, code, entries):
    """Sample a local, qualified subtopic if the sitemap advertises one."""
    pattern = re.compile(re.escape(base) + r"/topics/[a-z-]+/[a-z-]+")
    for entry in entries.findall(NS + "url"):
        url = entry.findtext(NS + "loc") or ""
        if not pattern.fullmatch(url):
            continue
        page = check_page(url, code, "subtopic")
        require(not page.empty_feed and page.has_structured_data, "incomplete subtopic page")
        require(page.meta.get("og:url") == [url], "subtopic Open Graph URL mismatch")
        links = [(link.get("hreflang"), link.get("href")) for link in entry.findall(XHTML + "link")
                 if link.get("rel") == "alternate"]
        require((code, url) in links and len(set(links)) == len(page.alternates) == len(links)
                and set(page.alternates) == set(links), "subtopic hreflang mismatch")
        parent_url = url.rsplit("/", 1)[0]
        parent = check_page(parent_url, code, "category")
        require(url in parent.topic_links and parent_url in page.topic_links, "subtopic navigation mismatch")
        return


def check_locale(origin, locale, index, alternates, feed):
    code = locale["code"]
    segment = locale["segment"]
    base = f"{origin}/{segment}"
    try:
        expected = {} if feed.empty_feed else alternates
        require(len(feed.alternates) == len(expected) and dict(feed.alternates) == expected,
                "incorrect feed hreflang links")
        child = f"{origin}/sitemap-{segment}-1.xml"
        if feed.empty_feed and not feed.has_fiction:
            require(child not in index, "unexpected empty locale sitemap")
            return code, None
        require(child in index, "first locale sitemap absent from sitemap index")
        entries = sitemap(child, "urlset", "locale sitemap")
        locations = [entry.findtext(NS + "loc") for entry in entries.findall(NS + "url")]
        require(locations.count(base) == int(not feed.empty_feed), "incorrect locale feed count in sitemap")
        check_subtopic(base, code, entries)
        story_pattern = re.compile(re.escape(base) + r"/confession/[a-zA-Z0-9_-]+")
        story = next((url for url in locations if url and story_pattern.fullmatch(url)), None)
        require(story is not None, "locale sitemap contains no confession sample")
        page = check_page(story, code, "confession sample")
        require(not page.alternates, "unexpected language variants on individual confession")
        require(page.has_structured_data, "missing structured page data")
        require(page.has_story_body, "confession sample has no server-rendered body")
        require(page.meta.get("og:url") == [story], "confession sample Open Graph URL mismatch")
        return code, None
    except ValueError as exc:
        return code, str(exc)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="canonical HTTPS origin (HTTP allowed for localhost smoke tests)")
    parser.add_argument("--allow-empty", action="store_true", help="check partial catalog, including noindex and fiction-only feeds")
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    parsed = urllib.parse.urlsplit(origin)
    if not parsed.hostname or parsed.username or parsed.path or parsed.query or parsed.fragment or (
        parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"})
    ):
        parser.error("provide a canonical origin without a path")
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    locales = catalog["locales"]
    try:
        robots, _ = fetch(origin + "/robots.txt", "robots.txt")
        require(f"Sitemap: {origin}/sitemap.xml" in robots.splitlines(), "robots.txt sitemap mismatch")
        index = sitemap(origin + "/sitemap.xml", "sitemapindex", "sitemap index")
        children = {entry.findtext(NS + "loc") for entry in index.findall(NS + "sitemap")}
        require(children, "no published locale to verify")
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
            feeds = dict(executor.map(
                lambda loc: (loc["code"], check_page(origin + "/" + loc["segment"], loc["code"],
                                                      loc["code"] + " feed", args.allow_empty)), locales))
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 1
    alternates = {code: feed.canonical[0] for code, feed in feeds.items() if not feed.empty_feed}
    fallback = catalog["first_visit"]["fallback"]
    if fallback in alternates:
        alternates["x-default"] = alternates[fallback]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        results = list(executor.map(lambda loc: check_locale(origin, loc, children, alternates, feeds[loc["code"]]), locales))
    for code, error in results:
        print(f"{code}: {'OK' if error is None else error}")
    passed = sum(error is None for _, error in results)
    print(f"SEO locales passed: {passed}/{len(locales)}")
    print(f"Reader feeds with published stories: {sum(not feed.empty_feed for feed in feeds.values())}/{len(locales)}")
    return int(passed != len(locales))


if __name__ == "__main__":
    sys.exit(main())
