# Staff ID card design

Supplied by the user on 27 December 2026. This is the default card template for Phase 3. Portrait, front and back.

## Front (`front.png`)
| In the picture | On a staff card |
| --- | --- |
| Green top with the repeating person pattern, gold line below it | Same |
| Round photo with a gold ring, overlapping the green and white areas | The passport photograph kept on the employee’s record (asked for by the user on 28 December 2026) |
| "Frank Jane Doe" | Employee's full name |
| (not in the picture) | Job position, under the name (asked for by the user on 29 December 2026) |
| Phone number line | Staff ID |
| Green tick and "Personal" | Tick and the employee's department |
| QR code in dark green | QR code that identifies the card |
| Korè logo and "Stop food waste. Start direct trade" | Same |
| Thin gold border with rounded corners | Same, following the shape of the physical card |
| Share button | Left out: it belongs to a phone screen, not a printed card |

The person in the picture is only a sample and must not be used in the product or in seed data.

## Back (`back.png`)
Dark green, faint repeating Korè wordmark, and the large gold accent from the logo in the centre.

## Colours
Green `#194332`, gold `#D3A014`, tick and department `#3FA97E`, text `#191D31`. Typeface: Outfit.

## QR code
Required by the user: it must really work. Each card gets its own code. Scanning it opens a page that says whether the card is active, expired or revoked.
Done means: the code is decoded from the finished print layout by an automated test, and the address it holds opens the right card.
The code identifies a card. It is not a key and must never open a door by itself.
