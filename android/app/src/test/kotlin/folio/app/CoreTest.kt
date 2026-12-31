package folio.app

import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)   // for org.json
class CoreTest {
    private val day = LocalDate.of(2026, 12, 31)
    private fun plan(id: String, next: LocalDate) = DcaPlan(id, id.uppercase(), 1000.0, next)

    @Test fun onlyNewPhotosOfPickedAlbums() {
        val albums = listOf(Album("a", "K PLUS", 100))
        val photos = listOf(Photo(3, "a", 120), Photo(1, "a", 99), Photo(2, "a", 100), Photo(4, "camera", 130), Photo(5, "a", 125))
        assertEquals(listOf(2L, 3L), newPhotos(photos, albums, setOf("5")).map { it.id })
    }

    @Test fun remindsOnTheDayAndThreeTimesAfter() {
        var said = emptyMap<String, Int>()
        val days = (-1..30L).filter { n ->
            val (due, next) = dueReminders(listOf(plan("voo", day)), said, day.plusDays(n))
            said = next
            due.isNotEmpty()
        }
        assertEquals(listOf(0L, 1L, 3L, 7L), days)
    }

    @Test fun aNewRoundIsRemindedAgainAndALateLookOnlyOnce() {
        val (first, said) = dueReminders(listOf(plan("voo", day)), emptyMap(), day.plusDays(5))
        assertEquals(1, first.size)
        assertEquals(0, dueReminders(listOf(plan("voo", day)), said, day.plusDays(5)).first.size)
        assertEquals(1, dueReminders(listOf(plan("voo", day.plusMonths(1))), said, day.plusMonths(1)).first.size)
    }

    @Test fun cardsAreRemindedThreeDaysAndOneDayBefore() {
        fun days(b: Bill, from: Long = -10): List<Long> {
            var said = emptyMap<String, Int>()
            return (from..2L).filter { n -> billReminders(listOf(b), said, day.plusDays(n)).let { said = it.second; it.first.isNotEmpty() } }
        }
        assertEquals(listOf(-3L, -1L), days(Bill(Kind.CARD, "KTC", 1.0, day)))
        assertEquals(listOf(-1L), days(Bill(Kind.SUB, "Netflix", 1.0, day)))
        assertEquals(listOf(-2L, -1L), days(Bill(Kind.CARD, "KTC", 1.0, day), -2))   // the phone was off
        assertEquals(listOf(0L), days(Bill(Kind.SUB, "Netflix", 1.0, day), 0))
        // Paid, and entered again with another amount.
        val said = billReminders(listOf(Bill(Kind.CARD, "KTC", 1.0, day)), emptyMap(), day.minusDays(3)).second
        val gone = billReminders(emptyList(), said, day.minusDays(2)).second
        assertEquals(0, billReminders(listOf(Bill(Kind.CARD, "KTC", 2.0, day)), gone, day.minusDays(2)).first.size)
        assertEquals(emptyMap<String, Int>(), billReminders(emptyList(), said, day.plusDays(1)).second)
    }

    @Test fun theNextChargeIsThatOfTheWebApp() {
        fun next(start: String, today: String, cycle: String = "monthly", more: Map<String, Any?> = emptyMap()) =
            subBill(mapOf("name" to "N", "amount" to 10L, "active" to true, "cycle" to cycle, "startDate" to start) + more, LocalDate.parse(today))
        assertEquals("2027-02-28", next("2026-10-31", "2027-02-01")?.date.toString())
        assertEquals("2027-03-31", next("2026-10-31", "2027-03-01")?.date.toString())   // back to the 31st
        assertEquals("2027-01-05", next("2027-01-05", "2027-01-05")?.date.toString())
        assertEquals("2027-06-01", next("2025-06-01", "2026-12-31", "yearly")?.date.toString())
        assertEquals(359.0, next("2026-10-31", "2027-02-01", more = mapOf("amountThb" to 359L))!!.amount, 0.0)
        assertNull(next("2026-10-31", "2027-02-01", more = mapOf("active" to false)))
        assertNull(next("", "2027-02-01"))
        assertEquals(emptyList<Bill>(), cardBills(mapOf("cards" to listOf(mapOf("card" to "A"), "x", null))))
        assertEquals(emptyList<Bill>(), cardBills(emptyMap()))
    }

    @Test fun readsThePlanAsTheWebAppSavesIt() {
        assertEquals(DcaPlan("x", "VOO", 5000.0, day), dcaPlan("x", mapOf("ticker" to "VOO", "amount" to 5000L, "nextISO" to "2026-12-31")))
        assertNull(dcaPlan("x", mapOf("ticker" to "VOO", "amount" to 5000L, "nextISO" to "")))
        assertNull(dcaPlan("x", mapOf("next" to "31 ธ.ค.")))
    }

    @Test fun sumsTheSheetLikeTheWebApp() {
        val t = Totals.ofSheet("""{"holdings":[{"Asset":"A","Market Value":1500,"Unrealized P/L":500},{"Asset":"B","Market Value":"500.5","Unrealized P/L":"-0.5"},{"Asset":"C","Market Value":""}]}""", 7)!!
        assertEquals(2000.5, t.value, 0.0)
        assertEquals(499.5, t.gain, 0.0)
        assertEquals(499.5 / 1501 * 100, t.percent!!, 1e-9)
        assertEquals(t, Totals.parse(t.toText()))
    }

    @Test fun anErrorIsNotAPortfolio() {
        listOf("""{"error":"x","holdings":[{"Market Value":1}]}""", "<html>", "{}", """{"holdings":[]}""", """{"FUND":{"nav":10}}""").forEach { assertNull(it, Totals.ofSheet(it, 0)) }
    }

    @Test fun text() {
        assertEquals("฿1,234,568", baht(1234567.6)); assertEquals("-฿50", signedBaht(-50.0)); assertEquals("+฿50", signedBaht(50.0)); assertEquals("฿0", signedBaht(-0.2))
        assertEquals("วันนี้", whenDue(plan("a", day), day)); assertEquals("เลยมา 2 วัน", whenDue(plan("a", day), day.plusDays(2)))
        assertEquals("5 ม.ค.", whenDue(plan("a", LocalDate.of(2027, 1, 5)), day))
    }

    @Test fun theAlarmIsTheNextOne() {
        val zone = ZoneId.of("Asia/Bangkok")
        fun at(h: Int, d: Int = 30) = ZonedDateTime.of(2026, 12, d, h, 0, 0, 0, zone).toInstant().toEpochMilli()
        assertEquals(at(9), Portfolio.nextAlarm(at(8), 540, zone))
        assertEquals(at(9, 31), Portfolio.nextAlarm(at(9), 540, zone))
    }
}
