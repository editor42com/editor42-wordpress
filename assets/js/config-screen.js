/**
 * Settings > Editor42: the toolbar builder on this screen. The builder itself
 * (assets/js/toolbar-builder.js) knows no CMS; this file gives it the manifest,
 * presets and saved layout (window.editor42ConfigScreen, printed by
 * includes/settings.php), a headless engine instance for the icons, and the
 * two hidden fields the settings form posts.
 */
( function () {
	'use strict';

	var data = window.editor42ConfigScreen;

	function init() {
		var Builder = window.Editor42ToolbarBuilder;
		var root = document.getElementById( 'editor42-toolbar-config' );
		var hidden = document.getElementById( 'editor42-layout-field' );
		var presetField = document.getElementById( 'editor42-preset-field' );
		var menubarBox = document.querySelector( 'input[name="editor42_settings[menubar]"]' );

		if ( ! root || ! data || ! Builder || ! hidden || ! presetField ) {
			return;
		}

		Builder.create( {
			root: root,
			buttons: data.buttons,
			presets: data.presets,
			layout: data.layout,
			preset: data.preset,
			maxLines: data.maxRows,
			strings: data.strings,

			// A headless instance through the plugin's own boot (assets/js/boot.js),
			// with every plugin the manifest knows, so every button has its icon.
			boot: function ( ta ) {
				var s = window.editor42wpSettings;

				if ( ! s || ! s.engineUrl || ! window.editor42wp ) {
					return Promise.resolve( null );
				}
				s.editors[ ta.id ] = { wpautop: false, visual: true, height: 0 };
				s.config.toolbar = false;
				s.config.menubar = false;
				s.config.statusbar = false;
				s.config.plugins = data.plugins;
				if ( data.externalPlugins && Object.keys( data.externalPlugins ).length ) {
					s.config.external_plugins = data.externalPlugins;
				}
				return window.editor42wp.boot( ta.id, ta );
			},

			// The layout travels as JSON in a hidden field. A preset means the
			// preset, not a frozen copy of it: nothing is posted for one.
			onChange: function ( rows, preset ) {
				hidden.value = 'custom' === preset ? JSON.stringify( rows ) : '';
				presetField.value = preset;
			},

			// Full-featured comes with the menubar and Simple without: the menubar
			// checkbox follows a preset load. Editing buttons never touches it.
			onPreset: function ( key ) {
				if ( menubarBox ) {
					menubarBox.checked = 'full' === key;
				}
			}
		} );
	}

	if ( 'loading' === document.readyState ) {
		document.addEventListener( 'DOMContentLoaded', init );
	} else {
		init();
	}
} )();
