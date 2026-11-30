<?php
/**
 * Removes everything the plugin stored. Content is untouched, it is plain
 * post_content HTML that never depended on the plugin.
 *
 * @package Editor42
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'editor42_settings' );

if ( is_multisite() ) {
	// In batches: get_sites() stops at 100 by default, a large network has more.
	$editor42_offset = 0;
	do {
		$editor42_site_ids = get_sites(
			array(
				'fields' => 'ids',
				'number' => 200,
				'offset' => $editor42_offset,
			)
		);
		$editor42_batch    = count( $editor42_site_ids );
		foreach ( $editor42_site_ids as $editor42_site_id ) {
			switch_to_blog( $editor42_site_id );
			delete_option( 'editor42_settings' );
			restore_current_blog();
		}
		$editor42_offset += 200;
	} while ( 200 === $editor42_batch );
}
