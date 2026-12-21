"""No-network regression checks for qualified subtopic discovery."""

import unittest
import xml.etree.ElementTree as xml
from unittest.mock import patch

from check_seo_release import NS, XHTML, Page, check_subtopic


class SubtopicSmokeTests(unittest.TestCase):
    base = "https://synthetic.example/pt-br"
    parent = base + "/topics/family"
    url = parent + "/mother"

    def entries(self, url):
        return xml.fromstring(
            f'<urlset xmlns="{NS[1:-1]}" xmlns:xhtml="{XHTML[1:-1]}">'
            f'<url><loc>{url}</loc><xhtml:link rel="alternate" hreflang="pt-BR" href="{url}"/></url>'
            '</urlset>'
        )

    @patch("check_seo_release.check_page")
    def test_optional_sample_never_follows_an_untrusted_or_unqualified_url(self, check):
        for url in [self.parent, self.url + "?q=x", self.url + "/extra", self.url.replace("synthetic", "other")]:
            check_subtopic(self.base, "pt-BR", self.entries(url))
        check.assert_not_called()

    @patch("check_seo_release.check_page")
    def test_html_xml_and_navigation_must_agree(self, check):
        child = Page(f'<script type="application/ld+json"></script><meta property="og:url" content="{self.url}">'
                     f'<link rel="alternate" hreflang="pt-BR" href="{self.url}"><a href="{self.parent}">Parent</a>')
        parent = Page(f'<a href="{self.url}">Topic</a>')
        check.side_effect = [child, parent, child, parent, child]
        entries = self.entries(self.url)
        check_subtopic(self.base, "pt-BR", entries)
        parent.topic_links.clear()
        with self.assertRaisesRegex(ValueError, "navigation mismatch"):
            check_subtopic(self.base, "pt-BR", entries)
        child.alternates.clear()
        with self.assertRaisesRegex(ValueError, "hreflang mismatch"):
            check_subtopic(self.base, "pt-BR", entries)

    @patch("check_seo_release.fetch")
    def test_standards_mode_requires_exactly_one_leading_doctype(self, fetch):
        from email.message import Message
        from check_seo_release import check_page
        headers = Message()
        headers["Content-Type"] = "text/html"
        for invalid in ["", "<p></p><!doctype html>", "<!doctype html><!DOCTYPE HTML>"]:
            fetch.return_value = invalid + "<html></html>", headers
            with self.assertRaisesRegex(ValueError, "one HTML doctype"):
                check_page(self.base, "pt-BR", "fixture")
