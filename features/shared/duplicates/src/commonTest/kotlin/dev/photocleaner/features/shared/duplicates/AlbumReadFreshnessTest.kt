package dev.photocleaner.features.shared.duplicates

import dev.photocleaner.features.shared.duplicates.model.GroupingSettings
import dev.photocleaner.features.shared.duplicates.model.GroupsBlocked
import dev.photocleaner.features.shared.protection.InventoryClassifier
import dev.photocleaner.features.shared.protection.model.Eligibility
import dev.photocleaner.features.shared.protection.model.InventoryClassification
import dev.photocleaner.features.shared.protection.model.UnknownReason
import dev.photocleaner.repositories.inventory.domain.RunStatus
import dev.photocleaner.repositories.inventory.domain.ScanRun
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A quick refresh carries an album's contents over from an earlier full read when Google reports the album
 * unchanged. Which album a photo is in, and so whether "in an album" protects it, is then only as fresh as
 * that full read: nothing may be trashed once it started more than a day ago, however fresh the scan.
 */
class AlbumReadFreshnessTest {
    private val specs = listOf(Spec("a", 1_000, 0.0), Spec("b", 2_000, 1.0))

    @Test
    fun a_quick_refresh_on_a_full_read_from_within_a_day_proves_what_a_full_read_would() {
        val result = classification(specs, fullReadStartedAtMs = NOW - 23 * HOUR)
        assertFalse(result.report.coverage.isStale)
        assertEquals(NOW - 23 * HOUR, result.report.coverage.albumsReadAtMs)
        assertTrue(result.items.all { it.eligibility == Eligibility.ELIGIBLE })
        assertNull(groupsBlocked(result))
    }

    @Test
    fun album_contents_from_a_full_read_more_than_a_day_old_make_a_scan_finished_now_out_of_date() {
        val result = classification(specs, fullReadStartedAtMs = NOW - 25 * HOUR)
        assertTrue(result.report.coverage.isStale)
        result.items.forEach {
            assertEquals(Eligibility.UNKNOWN, it.eligibility)
            assertEquals(setOf(UnknownReason.INVENTORY_STALE), it.unknownReasons)
        }
        assertEquals(GroupsBlocked.SCAN_STALE, groupsBlocked(result))
    }

    @Test
    fun a_full_read_is_dated_from_its_start_not_its_finish() {
        // Started 25 hours ago (paused and resumed, say): the albums it read first may be 25 hours old.
        val coverage = classify(ScanRun(1, "account-a", NOW - 25 * HOUR, NOW - HOUR, RunStatus.COMPLETED, null), NOW).report.coverage
        assertTrue(coverage.isStale)
        assertEquals(NOW - 25 * HOUR, coverage.albumsReadAtMs)
    }

    @Test
    fun album_contents_read_in_the_future_prove_nothing() {
        // Read an hour "from now": the clock moved back since, so their age is unknown.
        val run = ScanRun(1, "account-a", NOW + 2 * HOUR, NOW + 3 * HOUR, RunStatus.COMPLETED, null, fullReadStartedAtMs = NOW + HOUR)
        assertFalse(classify(run, NOW + 4 * HOUR).report.coverage.isStale)
        assertTrue(classify(run, NOW).report.coverage.isStale)
    }

    @Test
    fun album_contents_carried_from_after_the_run_started_are_refused() {
        val run = ScanRun(1, "account-a", NOW - HOUR, NOW, RunStatus.COMPLETED, null, fullReadStartedAtMs = NOW - HOUR + 1)
        assertFailsWith<IllegalArgumentException> { classify(run, NOW) }
    }

    private fun classify(run: ScanRun, nowMs: Long): InventoryClassification =
        InventoryClassifier.classify(librarySnapshot(specs, run), nowMs, kept = emptySet())

    private fun groupsBlocked(result: InventoryClassification): GroupsBlocked? =
        DuplicateGrouper.build(result, analyses(specs), GroupingSettings()).blocked

    private companion object {
        const val HOUR = 3_600_000L
    }
}
