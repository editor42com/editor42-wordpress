/* The Editor42 toolbar builder, the toolbar configurator shared by the Editor42 modules for
   WordPress, Drupal and Joomla. One source, copied into each module as it is. */

/**
 * The Editor42 toolbar builder: a drag and drop configurator for an Editor42
 * toolbar, drawn with the engine's own skin and icons so it looks exactly like
 * the editor will. Buttons move by drag and drop or by keyboard (the arrows,
 * Delete, the | key for a separator), lines by the handle at their end, and
 * every move is announced to screen readers.
 *
 * Nothing here knows the CMS. The host page passes what differs:
 *
 *   Editor42ToolbarBuilder.create( {
 *     root:      the element to render into (its content is replaced)
 *     buttons:   the manifest, name => { label, plugin, kind }; its order is
 *                the order of the available buttons
 *     presets:   { simple: rows, full: rows }, rows = arrays of button names,
 *                '|' for a separator; a `medium` preset is offered too when
 *                given (links in the order simple, medium, full, then others)
 *     layout:    the rows to start from
 *     preset:    a preset key, or 'custom', what the layout follows
 *     maxLines:  how many lines a toolbar may have (4)
 *     strings:   translations of the texts in DEFAULT_STRINGS (any subset)
 *     boot:      function ( textarea ) returning a promise of a booted engine
 *                instance on that textarea (toolbar, menubar and statusbar
 *                off, every plugin loaded): the icons are read from it, then
 *                it is removed. Without it the buttons show their labels.
 *     onChange:  function ( rows, preset ) after every change, preset being
 *                'custom' once a layout was edited, or the key just loaded
 *     onPreset:  function ( key ) right after a preset was loaded
 *   } )
 *
 * returns { getRows, getPreset, loadPreset( key ), destroy }.
 *
 * Markup and classes are the same on every CMS; the stylesheet next to this
 * file is scoped to the root's editor42-toolbar-builder class. The root gets
 * editor42-config-ready once the icons are in.
 */
( function () {
	'use strict';

	var DEFAULT_STRINGS = {
		availableButtons: 'Available buttons',
		yourToolbar: 'Your toolbar',
		separator: 'Separator',
		removeLine: 'Remove this line',
		moveLine: 'Move this line: drag it, or press the up and down arrow keys',
		dropHere: 'Drop buttons here',
		addLine: 'Add line',
		loadPreset: 'Load preset:',
		presetSimple: 'Simple',
		presetMedium: 'Medium',
		presetFull: 'Full-featured',
		keyboardHelp: 'Keyboard: on a toolbar button, the left and right arrows reorder it, up and down move it between lines and the available buttons, Delete takes it off, and the | key adds a separator after it. On a line handle, up and down move the line.',
		// What a screen reader hears after a move; %s and %1$s.. are filled in.
		movedToLine: '%1$s: line %2$s, position %3$s',
		movedToPalette: '%s: among the available buttons',
		lineMoved: 'Line moved to position %s',
		lineAdded: 'Line %s added',
		lineRemoved: 'Line %s removed',
		separatorAdded: 'Separator added after %s'
	};

	// The row controls, drawn as paths so they sit centered at any font.
	var ICONS = {
		grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h3v3H8zm5 0h3v3h-3zM8 10.5h3v3H8zm5 0h3v3h-3zM8 17h3v3H8zm5 0h3v3h-3z" fill="currentColor"></path></svg>',
		remove: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" fill="none"></path></svg>',
		add: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" stroke="currentColor" stroke-width="2.4" fill="none"></path></svg>',
		separator: '<span class="editor42-t-icon"><svg width="24" height="24"><path d="M12 5v14" stroke="currentColor" stroke-width="1.5"></path></svg></span>'
	};

	var probeCount = 0;

	function escapeHtml( text ) {
		return String( text ).replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' ).replace( /"/g, '&quot;' );
	}

	function isSep( name ) {
		return '|' === name;
	}

	function closest( target, selector ) {
		return target && target.closest ? target.closest( selector ) : null;
	}

	function el( tag, className, html ) {
		var node = document.createElement( tag );
		if ( className ) {
			node.className = className;
		}
		if ( html ) {
			node.innerHTML = html;
		}
		return node;
	}

	function create( options ) {
		var root = options.root;
		var buttons = options.buttons || {};
		var presets = options.presets || {};
		var maxLines = options.maxLines || 4;
		var strings = {};
		var rows = [];
		var preset = options.preset || 'full';
		var icons = {};
		var chevron = '';
		var paletteEl, replicaEl, addLineBtn, liveEl;
		var liveTick = false;
		var dragged = null;   // { type: 'chip', el, name, row, index } or { type: 'row', el, row }
		var ghost = null;     // the dragged button drawn at the spot it will land on
		var preview = null;   // { row, index } the ghost stands for
		var follower = null;  // the dragged button drawn under the pointer while it is away from the toolbar
		var grab = { x: 0, y: 0 };
		var blank = null;     // an empty drag image: the browser's own copy of the button would double the two above
		var focusNext = null;
		var key;

		for ( key in DEFAULT_STRINGS ) {
			strings[ key ] = ( options.strings && options.strings[ key ] ) || DEFAULT_STRINGS[ key ];
		}

		function manifest( name ) {
			return buttons[ name ] || { label: name, plugin: '', kind: 'button' };
		}

		function labelOf( name ) {
			if ( isSep( name ) ) {
				return strings.separator;
			}
			return ( icons[ name ] && icons[ name ].tooltip ) || manifest( name ).label || name;
		}

		function used() {
			var names = {};
			rows.forEach( function ( row ) {
				row.forEach( function ( name ) {
					if ( ! isSep( name ) ) {
						names[ name ] = true;
					}
				} );
			} );
			return names;
		}

		// ---- the pieces ---------------------------------------------------

		// A toolbar button as the engine would draw it: icon button, or the text
		// dropdown shape for the selects (paragraph style and friends).
		function makeChip( name, rowIndex, index ) {
			var b = document.createElement( 'button' );

			b.type = 'button';
			b.draggable = true;
			b.setAttribute( 'data-button', name );
			b.setAttribute( 'data-row', rowIndex );
			b.setAttribute( 'data-index', index );
			decorate( b );
			return b;
		}

		// The look of a chip from the current icon set. Runs again in place once
		// the engine has reported its icons, so no element is ever replaced under
		// a focused key or a drag in progress.
		function decorate( b ) {
			var name = b.getAttribute( 'data-button' );
			var def = manifest( name );
			var icon = icons[ name ];
			var span;

			b.className = 'editor42-t-tbtn editor42-chip';
			b.title = labelOf( name );
			b.setAttribute( 'aria-label', labelOf( name ) );
			b.textContent = '';

			if ( isSep( name ) ) {
				b.className += ' editor42-chip-separator';
				b.innerHTML = ICONS.separator;
			} else if ( 'select' === def.kind ) {
				b.className += ' editor42-t-tbtn--select editor42-t-tbtn--bespoke';
				b.innerHTML = '<span class="editor42-t-tbtn__select-label">' + escapeHtml( def.label ) + '</span>' +
					'<div class="editor42-t-tbtn__select-chevron">' + ( chevron || '' ) + '</div>';
			} else if ( icon && icon.svg ) {
				span = el( 'span', 'editor42-t-icon editor42-t-tbtn__icon-wrap', icon.svg );
				b.appendChild( span );
			} else {
				// No engine icon (the engine did not boot, or a plugin without one):
				// the label carries the button.
				b.className += ' editor42-t-tbtn--labeled';
				b.innerHTML = '<span class="editor42-t-tbtn__select-label">' + escapeHtml( def.label ) + '</span>';
			}
		}

		function redecorate() {
			root.querySelectorAll( '.editor42-chip' ).forEach( decorate );
		}

		function iconButton( className, label, icon ) {
			var b = document.createElement( 'button' );

			b.type = 'button';
			b.className = className;
			b.title = label;
			b.setAttribute( 'aria-label', label );
			b.innerHTML = icon;
			return b;
		}

		function renderRows() {
			var header = el( 'div', 'editor42-t-editor-header' );
			var overlord = el( 'div', 'editor42-t-toolbar-overlord' );

			replicaEl.textContent = '';
			header.appendChild( overlord );
			replicaEl.appendChild( header );

			rows.forEach( function ( row, r ) {
				var bar = el( 'div', 'editor42-t-toolbar editor42-row' );
				var group = null;
				var tools = el( 'div', 'editor42-row-tools' );
				var grip = iconButton( 'editor42-row-grip', strings.moveLine, ICONS.grip );
				var remove = iconButton( 'editor42-row-remove', strings.removeLine, ICONS.remove );
				var hint;

				bar.setAttribute( 'data-area', 'row' );
				bar.setAttribute( 'data-row', r );
				bar.setAttribute( 'role', 'group' );

				// A separator closes its group, as the | does in the engine's toolbar
				// string. The engine spaces the two groups with their padding; here the
				// separator is a button of that width standing in that padding, so the
				// groups on both sides of it drop theirs (editor42-sep-end / -start).
				row.forEach( function ( name, i ) {
					if ( ! group ) {
						group = el( 'div', 'editor42-t-toolbar__group' + ( i > 0 ? ' editor42-sep-start' : '' ) );
						bar.appendChild( group );
					}
					group.appendChild( makeChip( name, r, i ) );
					if ( isSep( name ) ) {
						group.classList.add( 'editor42-sep-end' );
						group = null;
					}
				} );

				if ( ! row.length ) {
					hint = el( 'span', 'editor42-drop-hint' );
					hint.textContent = strings.dropHere;
					bar.appendChild( hint );
				}

				grip.draggable = true;
				grip.setAttribute( 'data-row-grip', r );
				grip.disabled = rows.length <= 1;
				remove.setAttribute( 'data-remove-row', r );
				remove.disabled = rows.length <= 1;
				tools.appendChild( remove );
				tools.appendChild( grip );
				bar.appendChild( tools );

				overlord.appendChild( bar );
			} );

			addLineBtn.disabled = rows.length >= maxLines;
		}

		// The available buttons: everything the manifest knows that is not on the
		// toolbar, in manifest order, on one line. The separator supply comes
		// first and never runs out.
		function renderPalette() {
			var taken = used();
			var names = [ '|' ];
			var wrap = el( 'div', 'editor42-palette-line' );
			// The skin scopes everything under .editor42-t; that root class lays its
			// element out as a column, so it goes on a wrapper, not on the toolbar.
			var scope = el( 'div', 'editor42-t editor42-palette-scope' );
			var bar = el( 'div', 'editor42-t-toolbar editor42-palette-bar' );
			var group = el( 'div', 'editor42-t-toolbar__group' );

			Object.keys( buttons ).forEach( function ( name ) {
				if ( ! taken[ name ] ) {
					names.push( name );
				}
			} );

			bar.setAttribute( 'data-area', 'palette' );
			bar.setAttribute( 'role', 'group' );
			bar.setAttribute( 'aria-label', strings.availableButtons );
			names.forEach( function ( name ) {
				group.appendChild( makeChip( name, -1, -1 ) );
			} );
			bar.appendChild( group );
			scope.appendChild( bar );
			wrap.appendChild( scope );
			paletteEl.textContent = '';
			paletteEl.appendChild( wrap );
		}

		function render() {
			var target = null;

			renderRows();
			renderPalette();
			if ( focusNext ) {
				if ( focusNext.grip !== undefined ) {
					target = root.querySelector( '[data-row-grip="' + focusNext.grip + '"]' );
				} else if ( focusNext.row >= 0 ) {
					target = root.querySelector( '.editor42-row[data-row="' + focusNext.row + '"] [data-index="' + focusNext.index + '"]' );
				} else {
					target = root.querySelector( '.editor42-palette-bar [data-button="' + focusNext.name + '"]' );
				}
				if ( target ) {
					target.focus();
				}
				focusNext = null;
			}
		}

		// What a screen reader hears after a move: one of the strings, its %s
		// (or %1$s, %2$s...) filled in. The same sentence twice in a row must
		// still be read out, so every announcement ends differently.
		function announce( name ) {
			var args = Array.prototype.slice.call( arguments, 1 );
			var next = 0;
			var text = strings[ name ] || '';

			text = text.replace( /%(\d+)\$s|%s/g, function ( m, pos ) {
				var value = pos ? args[ parseInt( pos, 10 ) - 1 ] : args[ next++ ];
				return undefined === value ? '' : String( value );
			} );
			liveTick = ! liveTick;
			liveEl.textContent = text + ( liveTick ? '​' : '' );
		}

		function changed() {
			if ( options.onChange ) {
				options.onChange( rows.map( function ( r ) { return r.slice(); } ), preset );
			}
		}

		function commit() {
			render();
			preset = 'custom';
			changed();
		}

		// ---- moves ------------------------------------------------------------

		function removeAt( row, index ) {
			rows[ row ].splice( index, 1 );
		}

		function insertAt( row, index, name ) {
			rows[ row ].splice( index, 0, name );
		}

		// From (row, index) or the palette (row -1) into a row position.
		function moveToRow( name, fromRow, fromIndex, toRow, toIndex ) {
			if ( fromRow >= 0 ) {
				removeAt( fromRow, fromIndex );
				if ( fromRow === toRow && fromIndex < toIndex ) {
					toIndex--;
				}
			}
			toIndex = Math.max( 0, Math.min( toIndex, rows[ toRow ].length ) );
			insertAt( toRow, toIndex, name );
			focusNext = { row: toRow, index: toIndex };
			commit();
			announce( 'movedToLine', labelOf( name ), toRow + 1, toIndex + 1 );
		}

		function moveToPalette( name, fromRow, fromIndex ) {
			if ( fromRow < 0 ) {
				return;
			}
			removeAt( fromRow, fromIndex );
			focusNext = isSep( name ) ? null : { row: -1, name: name };
			commit();
			announce( 'movedToPalette', labelOf( name ) );
		}

		function moveRow( from, to ) {
			var row;

			to = Math.max( 0, Math.min( to, rows.length - 1 ) );
			focusNext = { grip: to };
			if ( from === to ) {
				render();
				return;
			}
			row = rows.splice( from, 1 )[ 0 ];
			rows.splice( to, 0, row );
			commit();
			announce( 'lineMoved', to + 1 );
		}

		function loadPreset( name ) {
			rows = ( presets[ name ] || [ [] ] ).map( function ( r ) { return r.slice(); } );
			preset = name;
			render();
			if ( options.onPreset ) {
				options.onPreset( name );
			}
			changed();
		}

		// ---- the drag image ---------------------------------------------------
		//
		// The browser's own copy of the dragged button would cover the ghost at
		// the landing spot, so it gets a blank image, and the button follows the
		// pointer only while it is away from the toolbar.

		function blankDragImage() {
			if ( ! blank ) {
				blank = el( 'div', 'editor42-drag-blank' );
				root.appendChild( blank );
			}
			return blank;
		}

		function makeFollower( chip, event ) {
			var rect = chip.getBoundingClientRect();
			// The skin scopes its button styles under .editor42-t.
			var scope = el( 'div', 'editor42-t editor42-drag-follower' );
			var copy = chip.cloneNode( true );

			grab.x = event.clientX - rect.left;
			grab.y = event.clientY - rect.top;
			copy.classList.remove( 'editor42-dragging' );
			copy.removeAttribute( 'draggable' );
			copy.removeAttribute( 'id' );
			copy.tabIndex = -1;
			copy.setAttribute( 'aria-hidden', 'true' );
			scope.appendChild( copy );
			scope.hidden = true;
			document.body.appendChild( scope );
			return scope;
		}

		function moveFollower( x, y, shown ) {
			if ( ! follower ) {
				return;
			}
			follower.hidden = ! shown;
			if ( shown ) {
				follower.style.transform = 'translate(' + Math.round( x - grab.x ) + 'px, ' + Math.round( y - grab.y ) + 'px)';
			}
		}

		function removeFollower() {
			if ( follower && follower.parentNode ) {
				follower.parentNode.removeChild( follower );
			}
			follower = null;
		}

		// ---- drag and drop ----------------------------------------------------

		function chipOf( target ) {
			return closest( target, '.editor42-chip' );
		}

		function areaOf( target ) {
			return closest( target, '[data-area]' );
		}

		function onDragStart( event ) {
			var grip = closest( event.target, '[data-row-grip]' );
			var chip = chipOf( event.target );
			var bar;

			if ( grip ) {
				bar = grip.closest( '.editor42-row' );
				dragged = { type: 'row', el: bar, row: parseInt( grip.getAttribute( 'data-row-grip' ), 10 ) };
				unlightRows();
				event.dataTransfer.setData( 'text/plain', 'row' );
				event.dataTransfer.effectAllowed = 'move';
				// The line itself moves under the pointer; no second copy of it.
				if ( event.dataTransfer.setDragImage ) {
					event.dataTransfer.setDragImage( blankDragImage(), 0, 0 );
				}
				return;
			}
			if ( ! chip ) {
				return;
			}
			dragged = {
				type: 'chip',
				el: chip,
				name: chip.getAttribute( 'data-button' ),
				row: parseInt( chip.getAttribute( 'data-row' ), 10 ),
				index: parseInt( chip.getAttribute( 'data-index' ), 10 )
			};
			event.dataTransfer.setData( 'text/plain', dragged.name );
			event.dataTransfer.effectAllowed = 'move';
			if ( event.dataTransfer.setDragImage ) {
				event.dataTransfer.setDragImage( blankDragImage(), 0, 0 );
			}
			removeFollower();
			follower = makeFollower( chip, event );
			// The dragged element is left as it is here: the browser takes its drag
			// image right after this handler, and Chrome gives up the drag when the
			// source is hidden before that. The first dragover hides it.
		}

		// Browsers fire dragend after drop, automation may not: the drop cleans up
		// itself, and this one also handles a cancelled drag (Escape, or a release
		// over nothing that takes the button).
		function onDragEnd() {
			var d = dragged;

			dragged = null;
			clearGhost();
			removeFollower();
			unhighlight();
			root.querySelectorAll( '.editor42-dragging, .editor42-row-dragging' ).forEach( function ( node ) {
				node.classList.remove( 'editor42-dragging', 'editor42-row-dragging' );
			} );
			if ( ! d ) {
				return;
			}
			if ( 'chip' === d.type ) {
				// Back in its place; Chrome dropped its focus while it was hidden.
				d.el.focus();
			} else {
				// The rows go back to the order the model has.
				focusNext = { grip: d.row };
				render();
			}
		}

		function unlightRows() {
			root.querySelectorAll( '.editor42-row-hot' ).forEach( function ( node ) {
				node.classList.remove( 'editor42-row-hot' );
			} );
		}

		function unhighlight() {
			root.querySelectorAll( '.editor42-drop-target' ).forEach( function ( node ) {
				node.classList.remove( 'editor42-drop-target' );
			} );
		}

		// On the document, not the builder: the preview has to go away when the
		// pointer leaves the toolbar, and only a dragover says where it is.
		function onDragOver( event ) {
			var area = areaOf( event.target );
			var inReplica = !! closest( event.target, '.editor42-replica' );
			var slot;

			if ( ! dragged ) {
				return;
			}

			if ( 'row' === dragged.type ) {
				if ( ! inReplica ) {
					return;
				}
				event.preventDefault();
				event.dataTransfer.dropEffect = 'move';
				dragged.el.classList.add( 'editor42-row-dragging' );
				if ( area && 'row' === area.getAttribute( 'data-area' ) && area !== dragged.el ) {
					moveRowPreview( dragged.el, area, event.clientY );
				}
				return;
			}

			if ( area && 'palette' === area.getAttribute( 'data-area' ) ) {
				// Off the toolbar: the row shows itself without the button.
				event.preventDefault();
				event.dataTransfer.dropEffect = 'move';
				clearGhost();
				dragged.el.classList.toggle( 'editor42-dragging', dragged.row >= 0 );
				area.classList.add( 'editor42-drop-target' );
				moveFollower( event.clientX, event.clientY, true );
				return;
			}

			unhighlight();
			if ( ! inReplica ) {
				// Over nothing that takes the button: it shows back where it is.
				clearGhost();
				dragged.el.classList.remove( 'editor42-dragging' );
				moveFollower( event.clientX, event.clientY, true );
				return;
			}

			event.preventDefault();
			event.dataTransfer.dropEffect = 'move';
			dragged.el.classList.add( 'editor42-dragging' );
			slot = measure( event.clientX, event.clientY );
			if ( ! preview || preview.row !== slot.row || preview.index !== slot.index ) {
				placeGhost( slot );
			}
			// The ghost shows the spot now; the copy under the pointer would only cover it.
			moveFollower( event.clientX, event.clientY, false );
		}

		// The element the ghost occupies: its own group when it opened one.
		function ghostBox() {
			if ( ! ghost || ! ghost.parentNode ) {
				return null;
			}
			return ghost.parentNode.classList.contains( 'editor42-ghost-group' ) ? ghost.parentNode : ghost;
		}

		// The spot the pointer points at, measured on the layout without the
		// ghost and without the hidden dragged button. That layout does not change
		// while the drag lasts, so the same pointer always gives the same spot and
		// the ghost never chases its own footprint.
		function measure( x, y ) {
			var box = ghostBox();
			var best = null;
			var bestDist = Infinity;
			var slot;

			if ( box ) {
				box.style.display = 'none';
			}
			replicaEl.querySelectorAll( '.editor42-row' ).forEach( function ( bar ) {
				var rect = bar.getBoundingClientRect();
				var dist = y < rect.top ? rect.top - y : ( y >= rect.bottom ? y - rect.bottom : 0 );
				if ( dist < bestDist ) {
					bestDist = dist;
					best = bar;
				}
			} );
			slot = { row: parseInt( best.getAttribute( 'data-row' ), 10 ) };
			slot.index = slotAt( best, slot.row, x, y );
			if ( box ) {
				box.style.display = '';
			}

			// The two spots around the dragged button itself are the same place.
			if ( slot.row === dragged.row && slot.index === dragged.index + 1 ) {
				slot.index = dragged.index;
			}
			return slot;
		}

		// The index in a row for a pointer position: before the first button on
		// the pointer's line whose middle is right of it, else after the last one
		// on that line. Coordinates only, so whatever element is under the pointer
		// changes nothing.
		function slotAt( bar, r, x, y ) {
			var chips = Array.prototype.slice.call( bar.querySelectorAll( '.editor42-chip:not(.editor42-dragging)' ) );
			var boxes = chips.map( function ( chip ) {
				return { el: chip, rect: chip.getBoundingClientRect() };
			} );
			var nearest = null;
			var nearestDist = Infinity;
			var last = null;
			var i, cy;

			for ( i = 0; i < boxes.length; i++ ) {
				cy = boxes[ i ].rect.top + boxes[ i ].rect.height / 2;
				if ( Math.abs( y - cy ) < nearestDist ) {
					nearestDist = Math.abs( y - cy );
					nearest = cy;
				}
			}
			if ( null === nearest ) {
				return rows[ r ].length;
			}
			for ( i = 0; i < boxes.length; i++ ) {
				cy = boxes[ i ].rect.top + boxes[ i ].rect.height / 2;
				if ( Math.abs( cy - nearest ) >= 1 ) {
					continue;
				}
				if ( x < boxes[ i ].rect.left + boxes[ i ].rect.width / 2 ) {
					return parseInt( boxes[ i ].el.getAttribute( 'data-index' ), 10 );
				}
				last = boxes[ i ].el;
			}
			return parseInt( last.getAttribute( 'data-index' ), 10 ) + 1;
		}

		// Draws the dragged button at the spot, as the toolbar will draw it: in the
		// group of the button it lands before, or after; in a new group after a
		// separator, or in an empty row.
		function placeGhost( slot ) {
			var bar = replicaEl.querySelector( '.editor42-row[data-row="' + slot.row + '"]' );
			var before, prev, group;

			if ( ! ghost ) {
				ghost = document.createElement( 'span' );
				ghost.setAttribute( 'data-button', dragged.name );
				decorate( ghost );
				ghost.classList.remove( 'editor42-chip' );
				ghost.classList.add( 'editor42-drop-ghost' );
				ghost.removeAttribute( 'title' );
				ghost.removeAttribute( 'aria-label' );
				ghost.setAttribute( 'aria-hidden', 'true' );
			}
			detachGhost();
			preview = slot;
			bar.classList.add( 'editor42-row-preview' );

			before = bar.querySelector( '.editor42-chip[data-index="' + slot.index + '"]' );
			if ( before ) {
				before.parentNode.insertBefore( ghost, before );
				return;
			}
			prev = bar.querySelector( '.editor42-chip[data-index="' + ( slot.index - 1 ) + '"]' );
			if ( prev && ! isSep( prev.getAttribute( 'data-button' ) ) ) {
				prev.parentNode.appendChild( ghost );
				return;
			}
			group = el( 'div', 'editor42-t-toolbar__group editor42-ghost-group' + ( prev ? ' editor42-sep-start' : '' ) );
			group.appendChild( ghost );
			if ( prev ) {
				bar.insertBefore( group, prev.parentNode.nextSibling );
			} else {
				bar.insertBefore( group, bar.firstChild );
			}
		}

		function detachGhost() {
			var box = ghostBox();

			if ( ! box ) {
				return;
			}
			box.parentNode.removeChild( box );
			if ( box !== ghost ) {
				box.removeChild( ghost );
			}
			root.querySelectorAll( '.editor42-row-preview' ).forEach( function ( node ) {
				node.classList.remove( 'editor42-row-preview' );
			} );
		}

		function clearGhost() {
			detachGhost();
			ghost = null;
			preview = null;
		}

		// The dragged row follows the pointer: above the row under it, or below.
		function moveRowPreview( moving, over, y ) {
			var rect = over.getBoundingClientRect();
			var after = y >= rect.top + rect.height / 2;

			if ( after ? over.nextElementSibling === moving : moving.nextElementSibling === over ) {
				return;
			}
			over.parentNode.insertBefore( moving, after ? over.nextSibling : over );
		}

		function onDrop( event ) {
			var area = areaOf( event.target );
			var inReplica = !! closest( event.target, '.editor42-replica' );
			var d = dragged;
			var slot, to;

			if ( ! d ) {
				return;
			}

			if ( 'row' === d.type ) {
				if ( ! inReplica ) {
					return;
				}
				event.preventDefault();
				// The rows are already in the order shown; the row's place is its index.
				to = Array.prototype.indexOf.call( d.el.parentNode.children, d.el );
				dragged = null;
				onDragEnd();
				moveRow( d.row, to );
				return;
			}

			if ( area && 'palette' === area.getAttribute( 'data-area' ) ) {
				event.preventDefault();
				dragged = null;
				onDragEnd();
				moveToPalette( d.name, d.row, d.index );
				return;
			}

			if ( ! inReplica ) {
				return;
			}
			event.preventDefault();
			// The spot shown is the spot taken. Automation may drop with no dragover
			// first; then the pointer decides.
			slot = preview || measure( event.clientX, event.clientY );
			dragged = null;
			onDragEnd();
			moveToRow( d.name, d.row, d.index, slot.row, slot.index );
		}

		// ---- keyboard ---------------------------------------------------------

		function onKeyDown( event ) {
			var grip = closest( event.target, '[data-row-grip]' );
			var chip = chipOf( event.target );
			var name, row, index;

			if ( grip ) {
				row = parseInt( grip.getAttribute( 'data-row-grip' ), 10 );
				if ( 'ArrowUp' === event.key && row > 0 ) {
					moveRow( row, row - 1 );
				} else if ( 'ArrowDown' === event.key && row < rows.length - 1 ) {
					moveRow( row, row + 1 );
				} else {
					return;
				}
				event.preventDefault();
				return;
			}

			if ( ! chip ) {
				return;
			}

			name = chip.getAttribute( 'data-button' );
			row = parseInt( chip.getAttribute( 'data-row' ), 10 );
			index = parseInt( chip.getAttribute( 'data-index' ), 10 );

			if ( row < 0 ) {
				// A palette button: Enter or Space puts it at the end of the last row.
				if ( 'Enter' === event.key || ' ' === event.key ) {
					event.preventDefault();
					moveToRow( name, -1, -1, rows.length - 1, rows[ rows.length - 1 ].length );
				}
				return;
			}

			if ( 'ArrowLeft' === event.key && index > 0 ) {
				moveToRow( name, row, index, row, index - 1 );
			} else if ( 'ArrowRight' === event.key && index < rows[ row ].length - 1 ) {
				moveToRow( name, row, index, row, index + 2 );
			} else if ( 'ArrowDown' === event.key ) {
				if ( row < rows.length - 1 ) {
					moveToRow( name, row, index, row + 1, rows[ row + 1 ].length );
				} else {
					moveToPalette( name, row, index );
				}
			} else if ( 'ArrowUp' === event.key ) {
				if ( row > 0 ) {
					moveToRow( name, row, index, row - 1, rows[ row - 1 ].length );
				} else {
					moveToPalette( name, row, index );
				}
			} else if ( 'Delete' === event.key || 'Backspace' === event.key ) {
				moveToPalette( name, row, index );
			} else if ( '|' === event.key ) {
				insertAt( row, index + 1, '|' );
				focusNext = { row: row, index: index + 1 };
				commit();
				announce( 'separatorAdded', labelOf( name ) );
			} else {
				return;
			}
			event.preventDefault();
		}

		function onClick( event ) {
			var remove = closest( event.target, '[data-remove-row]' );
			var load = closest( event.target, '[data-editor42-load-preset]' );
			var at;

			if ( remove && rows.length > 1 ) {
				at = parseInt( remove.getAttribute( 'data-remove-row' ), 10 );
				rows.splice( at, 1 );
				commit();
				announce( 'lineRemoved', at + 1 );
			} else if ( load ) {
				loadPreset( load.getAttribute( 'data-editor42-load-preset' ) );
			}
		}

		function onAddLine() {
			if ( rows.length < maxLines ) {
				rows.push( [] );
				commit();
				announce( 'lineAdded', rows.length );
			}
		}

		// ---- the icons, read from a headless engine instance ------------------

		function loadIcons( done ) {
			var host, ta, promise;

			if ( ! options.boot ) {
				done();
				return;
			}
			host = el( 'div', 'editor42-probe-host' );
			ta = document.createElement( 'textarea' );
			ta.id = 'editor42-toolbar-builder-probe-' + ( ++probeCount );
			host.appendChild( ta );
			document.body.appendChild( host );

			try {
				promise = Promise.resolve( options.boot( ta ) );
			} catch ( e ) {
				promise = Promise.reject( e );
			}
			promise.then( function ( ed ) {
				var all;
				if ( ed && ed.ui && ed.ui.registry ) {
					all = ed.ui.registry.getAll();
					Object.keys( all.buttons ).forEach( function ( name ) {
						var b = all.buttons[ name ];
						icons[ name ] = { svg: ( b.icon && all.icons[ b.icon ] ) || '', tooltip: b.tooltip || b.text || '' };
					} );
					chevron = all.icons[ 'chevron-down' ] || '';
				}
				if ( ed && ed.remove ) {
					ed.remove();
				}
				host.remove();
				done();
			} ).catch( function () {
				host.remove();
				done();
			} );
		}

		// ---- the markup -------------------------------------------------------

		function build() {
			var h3a = el( 'h3' );
			var h3b = el( 'h3' );
			var wrap = el( 'div', 'editor42-replica-wrap' );
			var controls = el( 'p', 'editor42-row-controls' );
			var presetsEl = el( 'span', 'editor42-presets' );
			var addLineText = el( 'span', 'editor42-row-add-text' );
			var help = null;

			root.classList.add( 'editor42-toolbar-builder' );
			root.textContent = '';
			if ( strings.keyboardHelp ) {
				help = el( 'p', 'editor42-tb-visually-hidden' );
				help.id = ( root.id || 'editor42-toolbar-builder' ) + '-help';
				help.textContent = strings.keyboardHelp;
				root.setAttribute( 'aria-describedby', help.id );
				root.appendChild( help );
			}
			h3a.textContent = strings.availableButtons;
			paletteEl = el( 'div', 'editor42-palette' );
			h3b.textContent = strings.yourToolbar;
			replicaEl = el( 'div', 'editor42-t editor42-t-editor42 editor42-replica' );
			wrap.appendChild( replicaEl );

			// "Add line" is its icon and its name: the name is on the button itself,
			// so it needs no tooltip.
			addLineBtn = el( 'button', 'editor42-row-add', ICONS.add );
			addLineBtn.type = 'button';
			addLineText.textContent = strings.addLine;
			addLineBtn.appendChild( addLineText );
			addLineBtn.setAttribute( 'data-editor42-add-row', '' );
			presetsEl.appendChild( document.createTextNode( strings.loadPreset + ' ' ) );
			presetOrder().forEach( function ( key ) {
				presetsEl.appendChild( presetLink( key, presetLabel( key ) ) );
			} );
			controls.appendChild( addLineBtn );
			controls.appendChild( presetsEl );

			liveEl = el( 'span', 'editor42-tb-visually-hidden' );
			liveEl.setAttribute( 'aria-live', 'polite' );
			liveEl.setAttribute( 'data-editor42-live', '' );

			root.appendChild( h3a );
			root.appendChild( paletteEl );
			root.appendChild( h3b );
			root.appendChild( wrap );
			root.appendChild( controls );
			root.appendChild( liveEl );
		}

		// The presets the host passed, the known ones in their usual order first.
		function presetOrder() {
			var known = [ 'simple', 'medium', 'full' ];
			var keys = Object.keys( presets );

			return known.filter( function ( k ) { return keys.indexOf( k ) !== -1; } )
				.concat( keys.filter( function ( k ) { return known.indexOf( k ) === -1; } ) );
		}

		function presetLabel( key ) {
			var name = 'preset' + key.charAt( 0 ).toUpperCase() + key.slice( 1 );

			return strings[ name ] || key;
		}

		function presetLink( name, label ) {
			var b = document.createElement( 'button' );

			b.type = 'button';
			b.className = 'editor42-preset-link';
			b.setAttribute( 'data-editor42-load-preset', name );
			b.textContent = label;
			return b;
		}

		// The handle lights its whole line up while the pointer or a keyboard
		// focus is on it: that is the line it moves. mouseenter does not bubble,
		// so its listener captures; during a drag nothing else lights up.
		function gripOf( target ) {
			return ! dragged && target && target.hasAttribute && target.hasAttribute( 'data-row-grip' ) && ! target.disabled ? target : null;
		}

		function gripFocused( grip ) {
			return grip === document.activeElement && grip.matches( ':focus-visible' );
		}

		function onGripEnter( event ) {
			var grip = gripOf( event.target );

			if ( grip && ( 'focusin' !== event.type || gripFocused( grip ) ) ) {
				grip.closest( '.editor42-row' ).classList.add( 'editor42-row-hot' );
			}
		}

		function onGripLeave( event ) {
			var grip = gripOf( event.target );

			// Still lit while the other one of pointer and keyboard focus is on it.
			if ( grip && ! gripFocused( grip ) && ! grip.matches( ':hover' ) ) {
				grip.closest( '.editor42-row' ).classList.remove( 'editor42-row-hot' );
			}
		}

		function destroy() {
			root.removeEventListener( 'dragstart', onDragStart );
			root.removeEventListener( 'dragend', onDragEnd );
			document.removeEventListener( 'dragover', onDragOver );
			root.removeEventListener( 'drop', onDrop );
			root.removeEventListener( 'keydown', onKeyDown );
			root.removeEventListener( 'click', onClick );
			root.removeEventListener( 'mouseenter', onGripEnter, true );
			root.removeEventListener( 'mouseleave', onGripLeave, true );
			root.removeEventListener( 'focusin', onGripEnter );
			root.removeEventListener( 'focusout', onGripLeave );
			removeFollower();
			clearGhost();
			root.classList.remove( 'editor42-toolbar-builder', 'editor42-config-ready' );
			root.textContent = '';
		}

		// ---- init -------------------------------------------------------------

		rows = ( options.layout || [] ).map( function ( r ) { return r.slice(); } );
		if ( ! rows.length ) {
			rows = [ [] ];
		}

		build();
		render();
		loadIcons( function () {
			redecorate();
			root.classList.add( 'editor42-config-ready' );
		} );

		root.addEventListener( 'dragstart', onDragStart );
		root.addEventListener( 'dragend', onDragEnd );
		document.addEventListener( 'dragover', onDragOver );
		root.addEventListener( 'drop', onDrop );
		root.addEventListener( 'keydown', onKeyDown );
		root.addEventListener( 'click', onClick );
		root.addEventListener( 'mouseenter', onGripEnter, true );
		root.addEventListener( 'mouseleave', onGripLeave, true );
		root.addEventListener( 'focusin', onGripEnter );
		root.addEventListener( 'focusout', onGripLeave );
		addLineBtn.addEventListener( 'click', onAddLine );

		return {
			getRows: function () {
				return rows.map( function ( r ) { return r.slice(); } );
			},
			getPreset: function () {
				return preset;
			},
			loadPreset: loadPreset,
			destroy: destroy
		};
	}

	window.Editor42ToolbarBuilder = {
		create: create,
		strings: DEFAULT_STRINGS
	};
} )();
