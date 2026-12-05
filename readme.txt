=== Editor42 ===
Contributors: editor42
Tags: classic editor, disable gutenberg, tinymce, rich text editor, wysiwyg
Requires at least: 6.2
Tested up to: 7.1
Requires PHP: 7.0
Requires CP: 2.0
Stable tag: 1.0.1
License: MIT
License URI: https://opensource.org/licenses/MIT

Up-to-date TinyMCE fork with security fixes: your new main editor on the classic screen, or a Gutenberg block to try it first. Free and MIT licensed.

== Description ==

[Editor42](https://editor42.com) brings the classic WordPress editor up to date. It is a free, MIT licensed fork of TinyMCE, the editor WordPress has always used for classic content, with the security fixes that WordPress's own copy never got. Make it your main editor, or try it first as a block in Gutenberg.

### Why Editor42

WordPress still edits classic content with TinyMCE 4, which has not been updated since 2020. The Editor42 fork starts from TinyMCE 6, with its fixes for a series of cross-site scripting (XSS) issues, and keeps getting updates.

It also closes the six published CVEs that the last MIT licensed TinyMCE left open:

* [CVE-2024-29203](https://nvd.nist.gov/vuln/detail/CVE-2024-29203): XSS through iframes in inserted content
* [CVE-2024-29881](https://nvd.nist.gov/vuln/detail/CVE-2024-29881): XSS through SVG images in object and embed elements
* [CVE-2026-47759](https://nvd.nist.gov/vuln/detail/CVE-2026-47759): stored XSS through the editor's internal attributes
* [CVE-2026-47760](https://nvd.nist.gov/vuln/detail/CVE-2026-47760): XSS through nested SVG content
* [CVE-2026-47761](https://nvd.nist.gov/vuln/detail/CVE-2026-47761): XSS through the media plugin
* [CVE-2026-47762](https://nvd.nist.gov/vuln/detail/CVE-2026-47762): stored XSS through protected comments

Every fix, with the tests that prove it: [editor42.com/docs/security](https://editor42.com/docs/security).

### Your new primary editor OR a Gutenberg block

Make Editor42 your main editor: choose it on Settings > Editor42, and posts, pages and custom post types open on the classic editing screen with Editor42 running it, in place of Gutenberg. You can switch back at any time.

Want to try it first? Out of the box, Editor42 adds a Gutenberg block, a bridge to the full switch: rich text with a real toolbar, right between your other blocks. Its toolbar stays in view on long texts, and it goes fullscreen when you need room. A Classic block or a few paragraphs turn into an Editor42 block with one click, and back into separate blocks just as easily.

### Everything on the toolbar

* Tables, text and background colors, emoji, find and replace, and the source code view.
* Two toolbars to start from, Full-featured and Simple.
* A drag and drop builder for a toolbar of your own, with as many lines as you like.

### Made for WordPress

* The media library wherever pictures come in: Add Media, the image dialog, and pictures you paste or drop.
* Captions and image alignment, stored exactly as the classic editor stored them.
* The WordPress link dialog, with search over your posts and pages.
* Live previews of galleries, audio, video and embeds.
* Product descriptions, text widgets and other plugin fields get Editor42 too.
* Your theme's fonts and colors in the block, and on the classic screen with a theme that has a theme.json.
* Right-to-left languages.

### Your content stays yours

Posts are stored as standard HTML, the way the classic editor stored them, so they stay valid if you ever deactivate the plugin. The editor ships inside the plugin and loads from your own site: no accounts, no tracking, no CDN.

== Installation ==

1. In your admin, open Plugins > Add Plugin and search for Editor42.
2. Press Install Now, then Activate.
3. Choose Editor42 as your main editor on Settings > Editor42, or try it first as a block in Gutenberg.

Step 3 is for WordPress. On ClassicPress, Editor42 is your editor as soon as it is active.

== Frequently Asked Questions ==

= Does it disable Gutenberg? =

Yes, once you choose Editor42 as your main editor on Settings > Editor42: posts, pages and custom post types then open on the classic screen with Editor42. Until then Gutenberg stays and gets the Editor42 block, so you can try it first. Switch back, or deactivate the plugin, and Gutenberg returns.

= Do I still need the Classic Editor plugin? =

No. With Editor42 as your main editor, the classic editing screen is back without it, so you can deactivate the Classic Editor plugin.

= How is the Editor42 block different from the Classic block? =

The Classic block runs the TinyMCE 4 inside WordPress, in a popup since WordPress 7.0. The Editor42 block edits in place, with the up-to-date editor and the toolbar you set up. One click turns a Classic block into an Editor42 block.

= Will my existing posts change? =

They open and save as they did with the classic editor, with one exception: the editor removes scripts and style blocks when a post is edited on the Visual tab. Everything is stored as standard HTML.

= What happens if I deactivate it? =

Your editors are the stock ones again, and your posts stay as they are. Editor42 blocks keep showing on your site, and Gutenberg offers to keep them as HTML.

= Can I choose the toolbar buttons? =

Yes. Settings > Editor42 has two ready toolbars, Full-featured and Simple, and a drag and drop builder for your own layout, with as many lines as you need. It works with the keyboard too.

= Do I still need Advanced Editor Tools (TinyMCE Advanced)? =

No. The buttons it is installed for are part of Editor42: tables, text and background colors, find and replace, the source code view and more, and Settings > Editor42 has a drag and drop toolbar builder of its own. If it is active already, it can stay: it keeps setting up the TinyMCE inside WordPress, which still runs the Classic block.

= My plugin adds a button to the classic editor. Where is it? =

Buttons made for the TinyMCE inside WordPress do not load in Editor42, which is a newer editor. A plugin can add its button to Editor42 with two filters; the README in the plugin has an example.

= Does it load anything from outside my site? =

No. The editor ships inside the plugin and loads from your site, with no accounts and no tracking. Embeds such as a YouTube video still come from their own sites, as with any WordPress editor.

= Which versions of WordPress does it work with? =

WordPress 6.2 and later, and ClassicPress 2.x. ClassicPress has no Gutenberg, so there Editor42 replaces the classic editor as soon as it is active.

= Where is the source code? =

On GitHub: [the editor](https://github.com/editor42com/editor42) and [this plugin](https://github.com/editor42com/editor42-wordpress). Everything in the plugin ships readable, with the readable file next to every minified file of the editor, and the README in the plugin has the build steps.

== Screenshots ==

1. The classic editing screen with Editor42: the menubar, the Full-featured toolbar, a captioned picture from the media library and a table.
2. The Editor42 block in Gutenberg, right between your other blocks.
3. Settings > Editor42: make Editor42 your main editor or keep it as a Gutenberg block, and build your toolbar by drag and drop.

== Changelog ==

### 1.0.1
* Security: the bundled editor is now [Editor42 42.0.1](https://editor42.com/docs/changelog). It extends the fix for stored XSS in the media plugin to the element a media placeholder names, hardens the HTML parser, the sanitizing of SVG and the way the editor finds its own files, and updates DOMPurify to 3.5.1 and PrismJS to 1.30.0.
* Settings > Editor42: the buttons you can add look as they do on the toolbar, and a toolbar line too long for the settings screen wraps as one line, with no rule across it.
* Settings > Editor42: a button with a menu (the lists, the colors, the table) shows its arrow there as on the toolbar, so a line is as long as it will be in the editor.
* A gallery in the editor shows its pictures in the gallery's columns, as on your site.
* The word count in the editor's status bar counts your text only, no longer the code inside gallery, audio, video and playlist previews.

### 1.0.0
* First release, for WordPress 6.2 and later and ClassicPress 2.x: the Editor42 block, Editor42 as the main editor on the classic screen, the media library with captions, live previews, two toolbars and a toolbar builder, Editor42 in other plugins' editor fields and right-to-left languages.

== Upgrade Notice ==

= 1.0.1 =
Security update: Editor42 42.0.1 extends the fix for CVE-2026-47761 (stored XSS in the media plugin), hardens the HTML parser and SVG sanitizing, and updates DOMPurify and PrismJS. Also a clearer toolbar builder on Settings > Editor42.

= 1.0.0 =
First release.
