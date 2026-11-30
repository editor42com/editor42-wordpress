# Editor42 for WordPress

Rich text editing powered by [Editor42](https://editor42.com/), a free, MIT licensed fork of
TinyMCE with security fixes. The plugin ships the whole editor and loads nothing from anywhere
but your own site.

Two ways to use it, one switch on Settings > Editor42:

- **Block editor + the Editor42 block** (the default on WordPress). Gutenberg stays. You get an
  Editor42 block: free-form rich text with a real toolbar, right between your other blocks. It has
  its own section at the top of the inserter, text blocks convert into it (several at once too) and
  back, its toolbar stays in view while you scroll a long text, and fullscreen covers the whole
  window. It is a block of the current block API, so it edits in place in the Site Editor, the
  pattern editor and the device previews as well, and the block editor's shortcuts (Ctrl+S, the
  list view, the settings sidebar) work from inside its text. Its content is stored as plain HTML,
  nothing proprietary.
- **Editor42 as the editor.** The block editor is disabled for posts, pages and custom post types
  and the classic editing screen comes back, with Editor42 running it. Media library, captions, the
  WordPress link dialog, the Text tab with quicktags, live previews of galleries and embeds.
  Content is stored exactly the way the classic editor stored it.

In both, the text is drawn with your theme's styles while you edit (a theme with a theme.json:
its fonts, sizes and colours), the way the site draws it.

Wherever WordPress shows a classic editor outside the main post editor (product descriptions,
text widgets, plugin fields) Editor42 runs there too, unless you turn that off. A field that asks
for the lean toolbar (`teeny`) or for no Add Media button (`media_buttons => false`) gets that.
Spots that never had a visual editor (comment editing, bbPress forms) stay as they are.

Pictures come from the media library wherever they come in: Add Media, the Browse button of the
image dialog, and pictures pasted or dropped into the text, which are uploaded to the library.

The toolbar comes in two presets, Simple and Full-featured, and a configurator lets you arrange
your own layout, lines included, on a toolbar that looks exactly like the editor's. The menubar
above it is a switch of its own.

## Requirements

WordPress 6.2 or newer (tested up to 7.1), PHP 7.0 or newer. ClassicPress 2.x is supported: there
is no block editor there, so Editor42 replaces the bundled TinyMCE as soon as the plugin is active,
and deactivating the plugin brings the stock editor back.

## Installation

Upload the plugin ZIP on Plugins > Add Plugin, or drop the `editor42` folder into
`wp-content/plugins/`, then activate. Settings > Editor42 holds every option.

## Content

Nothing proprietary is written into your posts. In the block, content is plain HTML between the
block comments, like the Custom HTML block. A post written in the block editor keeps its blocks
when it is opened and saved on the classic screen. On the classic screen it is the classic loose form:
paragraphs restored by wpautop on output, captions as the regular `[caption]` shortcode, media
alignment as the usual `alignleft` classes. Deactivating the plugin leaves your content valid and
your site stock.

## Adding buttons from your own plugin

Two filters make a third-party engine plugin a first-class citizen of the toolbar configurator:

```php
add_filter( 'editor42_toolbar_buttons', function ( $buttons ) {
	$buttons['mybutton'] = array(
		'label'  => __( 'My button', 'my-plugin' ),
		'plugin' => 'myplugin',       // the engine plugin that registers it
	);
	return $buttons;
} );

add_filter( 'editor42_external_plugins', function ( $plugins ) {
	$plugins['myplugin'] = plugins_url( 'js/myplugin.js', __FILE__ );
	return $plugins;
} );
```

The engine plugin registers the button the usual way (`editor.ui.registry.addButton( 'mybutton', ... )`).
It then shows up in the configurator with the icon it registered, saved layouts accept it, and the
plugin script loads on every editor that shows the button.

Buttons added through the classic `mce_buttons` and `mce_external_plugins` filters are TinyMCE 4
code, written for the editor inside WordPress core; Editor42 is a newer engine and does not load
them. The engine registers itself as `window.tinymce` when nothing else holds that name, so core's
autosave, media library and link dialog find it, but its API is TinyMCE 6's: a TinyMCE 4 call such
as `editor.addButton()` will not run on it.

## Source

The plugin's own PHP, JavaScript and CSS ship unminified. The engine in `assets/editor42/` is
Editor42 42.0.0 as published in [editor42com/editor42-dist](https://github.com/editor42com/editor42-dist)
(tag `42.0.0`): every `.min.js` and `.min.css` file sits next to the readable file it was built
from, with its long data lines (the emoji list, Unicode tables, SVG icons) wrapped for reading. The source is the `editor42` branch of [editor42com/editor42](https://github.com/editor42com/editor42),
at its 42.0.0 release commit; `yarn && yarn build` there writes the same files to `modules/editor42/js/editor42/`.
Left out of the plugin: the dist README, `package.json`, `composer.json`, the typings, the
`codesample` plugin, the emoji image set, and the skins' script copies of their CSS with their
source maps (the editor loads the CSS files themselves). The Unicode tables of the word count and
the search come from `modules/polaris/src/main/ts/editor42/polaris/words/UnicodeData.ts` in the
source.

## License

MIT. The bundled Editor42 engine is MIT as well; the notices of the libraries inside it (DOMPurify,
Prism) ship with it in `assets/editor42/notices.txt`.
