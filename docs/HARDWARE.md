# Card readers, printers and doors

**No real device has been connected to Korè yet.** What follows separates what is built from what is proven.

| Device | Built | Tried with real hardware |
|---|---|---|
| USB card readers that follow the PC/SC standard, with NTAG215 cards | Yes | No |
| Pretend reader, printer, door controller and terminal | Yes, always labelled as simulated | Not applicable |
| ID card printers | Only the pretend one | No |
| Door controllers and locks | Only the pretend one | No |
| Attendance and biometric terminals | Only the pretend terminal | No |

Printers, door controllers and terminals each need an adapter for their make and model, written with the manufacturer's documentation and tested with the device.

## Staff cards: NTAG215
**These cards are not secure.** Their number and contents can be copied to another card in seconds with a phone. They are fine for attendance, where a colleague would notice, and for doors where little is at stake.

The system treats them as *basic*. A door can be set to need a stronger card, and then an NTAG215 never opens it. MIFARE DESFire EV2 or EV3 cards fit the same records later, without changing attendance or doors.

## What to buy
- **Reader:** a USB reader that says *PC/SC* and *ISO 14443 Type A*. Buy one and test it before you order more.
- **Printer:** ask the maker for its Windows development kit before you buy. The finished card is 85.6 × 54 mm.
- **Door controller:** it must keep its own list of allowed cards, so doors work when the office server is off. It needs a documented way to send that list and collect events. Many smart locks have neither.
- **Doors on an escape route** must open from the inside without power, a card or this system. Have them fitted by a professional who knows the fire rules.

## Try a real reader
1. Plug it in. Windows normally needs no driver.
2. The reader appears on the office's **Devices** page. It can scan cards for registration straight away. Set its use to *Registering cards* only if it should do nothing else.
3. Open **Staff cards**, choose the person, press **Start scan** and hold an NTAG215 card to the reader.
4. Check that the card's number matches what a phone's NFC app shows for the same card.
5. Take the reader out and put it back. The page should show it leaving and returning.

Record the make and model in the table above once it passes.

## Add an adapter
Adapters are in `device-bridge/src/adapters`; `simulators.ts` is the complete example. An adapter finds its devices, reports their state and events, and carries out commands from a fixed list. Then add it to `index.ts` and to `KORE_BRIDGE_ADAPTERS` in the office's settings. Don't log card numbers in full, and don't add a command that runs programs.
