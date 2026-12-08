package dev.photocleaner.features.shared.duplicates

import dev.photocleaner.features.shared.duplicates.model.GroupingSettings
import dev.photocleaner.features.shared.duplicates.model.MemberRole
import dev.photocleaner.features.shared.protection.InventoryClassifier
import dev.photocleaner.features.shared.protection.model.Eligibility
import dev.photocleaner.features.shared.protection.model.ProtectionChoices
import dev.photocleaner.features.shared.protection.model.ProtectionReason
import dev.photocleaner.repositories.inventory.domain.InventoryItem
import dev.photocleaner.repositories.inventory.domain.InventorySnapshot
import dev.photocleaner.repositories.inventory.domain.PhaseCursor
import dev.photocleaner.repositories.inventory.domain.RunStatus
import dev.photocleaner.repositories.inventory.domain.ScanPhase
import dev.photocleaner.repositories.inventory.domain.ScanRun
import dev.photocleaner.repositories.inventory.domain.StoredMediaType
import dev.photocleaner.repositories.review.domain.DecisionKind
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** "Kept by you": a photo the user kept in Photo Cleaner is protected, always, in every check of the shared rules. */
class KeptByYouTest {

    private fun snapshotOf(specs: List<Spec>) = InventorySnapshot(
        run = ScanRun(1, "account-a", NOW - 60_000, NOW, RunStatus.COMPLETED, null),
        cursors = listOf(ScanPhase.LIBRARY, ScanPhase.FAVOURITES, ScanPhase.ARCHIVE, ScanPhase.ALBUM_LIST).map { PhaseCursor(it, "", null, 1, 0, 0, completed = true) },
        items = specs.map { InventoryItem(it.key, dedupKey(it.key), it.takenAtMs, it.mediaType, it.favourite, it.archived, true, it.width, it.height, null) },
        favouriteDedupKeys = specs.filter { it.favourite }.map { dedupKey(it.key) }.toSet(),
        archivedDedupKeys = emptySet(),
        albums = emptyList(),
        albumMembership = emptyMap(),
    )

    @Test
    fun a_kept_photo_is_protected_even_with_every_protection_switched_off() {
        val specs = listOf(Spec("kept", 1_000, 0.0, favourite = true), Spec("plain", 2_000, 90.0), Spec("fav", 3_000, 180.0, favourite = true))
        val nothingChosen = ProtectionChoices(favourites = false, albums = false, archived = false)
        val items = InventoryClassifier.classify(snapshotOf(specs), NOW, chosen = nothingChosen, kept = setOf("kept")).items.associateBy { it.item.mediaKey }
        assertEquals(Eligibility.PROTECTED, items.getValue("kept").eligibility)
        // The favourite reason is switched off; the keep is not a choice.
        assertEquals(setOf(ProtectionReason.KEPT_BY_YOU), items.getValue("kept").protectionReasons)
        assertEquals(Eligibility.ELIGIBLE, items.getValue("plain").eligibility)
        assertEquals(Eligibility.ELIGIBLE, items.getValue("fav").eligibility)
        assertTrue(ProtectionChoices(favourites = false, albums = false, archived = false).covers(ProtectionReason.KEPT_BY_YOU))
    }

    @Test
    fun keeping_adds_to_the_other_reasons_and_is_counted_as_protected() {
        val result = classification(listOf(Spec("fav", 1_000, 0.0, favourite = true), Spec("kept", 2_000, 90.0), Spec("plain", 3_000, 180.0)), kept = setOf("fav", "kept"))
        val items = result.items.associateBy { it.item.mediaKey }
        assertEquals(setOf(ProtectionReason.FAVOURITE, ProtectionReason.KEPT_BY_YOU), items.getValue("fav").protectionReasons)
        assertEquals(setOf(ProtectionReason.KEPT_BY_YOU), items.getValue("kept").protectionReasons)
        val photos = result.report.counts.single { it.mediaType == StoredMediaType.PHOTO }
        assertEquals(2, photos.protectedTotal)
        assertEquals(1, photos.eligible)
    }

    @Test
    fun a_kept_photo_of_unknown_status_is_protected_not_unknown() {
        val item = classification(listOf(Spec("kept", 1_000, 0.0, archived = null)), kept = setOf("kept")).items.single()
        assertEquals(Eligibility.PROTECTED, item.eligibility)
        assertEquals(setOf(ProtectionReason.KEPT_BY_YOU), item.protectionReasons)
    }

    @Test
    fun keeping_is_by_media_key_and_a_key_not_in_the_library_changes_nothing() {
        val items = classification(listOf(Spec("a", 1_000, 0.0)), kept = setOf("gone", dedupKey("a"))).items
        assertEquals(Eligibility.ELIGIBLE, items.single().eligibility)
    }

    @Test
    fun in_a_duplicate_group_a_kept_photo_is_the_keeper_never_selectable_and_says_why() {
        val specs = listOf(Spec("kept", 1_000, 0.0, sharpness = 10.0), Spec("sharp", 2_000, 3.0, sharpness = 900.0))
        val group = DuplicateGrouper.build(classification(specs, kept = setOf("kept")), analyses(specs), GroupingSettings()).groups.single()
        assertEquals("kept", group.keeper.photo.item.mediaKey)
        assertTrue("Protected: kept by you" in group.keeper.reasons)
        assertFalse(group.selectableMembers().any { it.photo.item.mediaKey == "kept" })
        assertFailsWith<IllegalArgumentException> { group.decisionItems(DecisionKind.APPROVED, setOf("kept")) }
        assertEquals(listOf("sharp"), group.decisionItems(DecisionKind.APPROVED, setOf("sharp")).map { it.mediaKey })
    }

    @Test
    fun a_kept_photo_beside_one_that_can_go_is_a_reference_and_all_kept_is_no_group() {
        val specs = listOf(Spec("a", 1_000, 0.0), Spec("b", 2_000, 3.0))
        assertEquals(emptyList(), DuplicateGrouper.build(classification(specs, kept = setOf("a", "b")), analyses(specs), GroupingSettings()).groups)
        val three = specs + Spec("c", 3_000, 6.0)
        val group = DuplicateGrouper.build(classification(three, kept = setOf("a", "b")), analyses(three), GroupingSettings()).groups.single()
        val keptOthers = group.members.filter { it.photo.item.mediaKey in setOf("a", "b") && it.role != MemberRole.KEEPER }
        assertEquals(listOf(MemberRole.REFERENCE), keptOthers.map { it.role })
        assertEquals(listOf("c"), group.selectableMembers().map { it.photo.item.mediaKey })
    }
}
