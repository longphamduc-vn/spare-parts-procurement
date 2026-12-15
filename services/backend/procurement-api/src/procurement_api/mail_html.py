"""The HTML of a mail as the web writes it (rich text editor, signature): only plain formatting
goes out. Scripts, event handlers, forms and outside images are dropped (``nh3``)."""

from __future__ import annotations

import nh3

_TAGS = {"p", "br", "div", "span", "b", "strong", "i", "em", "u", "s", "sub", "sup", "ul", "ol", "li", "a",
         "table", "thead", "tbody", "tr", "th", "td", "hr", "h1", "h2", "h3", "blockquote"}
_ATTRIBUTES = {"*": {"style"}, "a": {"href"}, "td": {"colspan", "rowspan"}, "th": {"colspan", "rowspan"}}
_STYLES = {"font-family", "font-size", "font-weight", "font-style", "color", "background-color", "text-decoration",
           "text-align", "vertical-align", "line-height", "width", "margin", "margin-left", "margin-top", "margin-bottom",
           "padding", "border", "border-top", "border-bottom", "border-collapse", "border-color", "border-style", "border-width"}


def clean_mail_html(html: str) -> str:
    return nh3.clean(html, tags=_TAGS, attributes=_ATTRIBUTES, filter_style_properties=_STYLES,
                     url_schemes={"http", "https", "mailto"}, link_rel=None)
