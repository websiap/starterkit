# Review of the prototypes by five kinds of schools

2026-12-31. Five workers played the person who makes the timetable, each with an invented school, starting from an empty one, using only the screen. The first three used GPT-6.1 Sol, the last two Gemini Helium. No real school or person is in it. Their findings were checked against the screenshots, the prototype, and SPEC.

| School | Result | What stopped them |
|---|---|---|
| Small pesantren (halaqah, ceremony) | Draft, not usable | Ceremony not at one time; replacing a teacher; the board's views (fixed) |
| SD, one class per level | Draft without teachers | Class teachers; cleaning up the common subjects; the board's views (fixed) |
| SMK, two majors | Not entered | 12 hours became 10; own rooms; subjects per major |
| SMA, 12 classes | Usable draft, no electives | Electives across classes; teachers with subjects from Excel |
| SMP, morning and afternoon | Usable draft | Friday start; teachers for mornings only; sharing |

## Faults of the prototype

- [x] In a new school the board's class and teacher views failed, and every button after that seemed dead.
- [x] The day header of an afternoon class was hundreds of pixels high.
- [x] "Semua pelajaran sudah mendapat tempat" reads as "the timetable is finished", also with lessons without a teacher (3 of 5 schools).
- [x] 12 hours silently become 10; the lesson sheet stops at 8. SPEC 3 allows 10 blocks of 6.
- [x] A subject cannot be renamed, and not deleted before its hours are emptied level by level (3 of 5). A teacher cannot be renamed.
- [x] The split "2+2+1" changes on a click instead of offering choices, and is read as sharing out teachers (4 of 5).
- [x] Codes such as BIND and USS must be matched with the full names (4 of 5).
- [x] The message about a move stays after undo.
- [x] "Bagikan otomatis" leaves lessons over when another division would fit.
- [x] With few teachers entered, the calculator advises a load of 208 hours.
- [x] On a phone the day names scroll away and lessons show no start time.

## In SPEC, missing from the guided page

Rooms of the school (5); unavailable hours, not only days (6); times that differ per day (3); printing, Excel and the public link (12); comparing drafts (11). The guided page must have a place for the first three.

## Not in SPEC

| Need | From | Proposal |
|---|---|---|
| A fixed time: ceremony on Monday, first period, for all classes together | Pesantren, SD | A lesson may have fixed places; generating keeps them |
| Replace a teacher in all lessons, the timetable stays | Pesantren, SD | "Ganti guru"; clashes that follow are listed. Substitution for a period stays out of scope |
| A class teacher for all subjects but some | SD | A class has a class teacher; a subject says "diajar guru kelas" |
| Subjects that differ between classes of a level | SMK | The hours table opens per class |
| Electives: classes mixed, four subjects at once | SMA | One combined lesson with several teachers that takes **all** its rooms, not one of them. Class lists of students stay outside the app |
| Paste "name, subjects" for teachers; class names with numbers or none | SMA, SD | In the paste preview; a choice when adding a level |
| All teachers in one table: hours per day, gaps | SMA, SMP | A summary next to the draft |
| Not morning and afternoon on every day | SMP | Later, with the rules of SPEC 13 |

## Keep

The six steps; pasting names; the calculator; reasons and colours when moving a lesson; "Mulai dari" with chosen classes; the speed.
