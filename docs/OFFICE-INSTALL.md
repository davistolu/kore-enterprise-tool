# Set up an office computer

One Windows computer in each office runs Korè Office: attendance, staff cards, doors and card printing for that office.

> The installer's contents have been run and checked from a folder. A full installation, update and removal have **not** been tried yet, because that needs a computer that can be changed. Do the first one on a spare computer.

## Choose the computer
- 64-bit Windows 10, 11 or Server, 4 GB of memory, 10 GB free
- Always on, never asleep, with a cable to the network and ideally a battery backup
- Somewhere only trusted people can reach. Anyone who can sign in to it as an administrator can read its records
- Turn on BitLocker, so a stolen disk can't be read

## Install
1. In Korè Enterprise, open **Office servers**, add one for the branch and keep its pairing code. It works once and only for a short time.
2. On the office computer, run `Kore-Office-Setup-x.y.z.exe`. Windows asks for permission.
   Until the installer is signed with a company certificate, Windows also warns that the publisher is unknown. Check that the file came from your own IT team.
3. Type the address of Korè Enterprise and choose whether other computers in the office can open the office screens.
4. When it finishes, the office screens open. Type the pairing code.
5. In the cloud, open the server's page and say what each device is used for.

Both parts start with Windows by themselves and start again if they stop. Nobody has to be signed in.

### Without the window, for IT
```
Kore-Office-Setup-0.1.0.exe /silent /cloud=https://enterprise.example.com
```
| Option | Meaning |
|---|---|
| `/thiscomputeronly` | Other computers can't open the office screens |
| `/practice` | Adds pretend devices |
| `/port=4400` | Uses another port (first installation only) |
| `/silent /uninstall` | Removes the program and keeps the records |
| `/silent /uninstall /deletedata` | Also deletes the records. Can't be undone |
| `/selftest=C:\empty-folder` | Runs everything from that folder, checks it and stops. Installs nothing |

## Open it from other computers
Use `https://<computer name>:4300`. The shorter `https://kore-server.local:4300` works if the computer is named `kore-server`, or if your router gives it that name.

The connection is encrypted with a certificate made for this office. Other computers warn about it until they trust it. Copy `C:\ProgramData\Kore Office\Trust this office.cer` from the office computer (an administrator has to), then either:
- double-click it on each computer and install it under **Trusted Root Certification Authorities**, or
- send it to every computer with Group Policy.

It can't be used to imitate any other site: the key that signed it is destroyed as soon as it is made. It lasts 825 days. The office log gives a reminder in the last 45, and running the installer again renews it.

**Antivirus programs** such as Avast read encrypted connections and show their own certificate instead. This is normal, but if the office screens show a warning only on such a computer, add the office address to the antivirus program's exceptions.

## When something is wrong
| What you see | What to do |
|---|---|
| The page doesn't open on the office computer | Open **Services** in Windows and check that *Korè Office Server* is running |
| It opens there but not from other computers | Check that Windows calls the network **Private**. The firewall rule doesn't open it on public networks |
| "Device Bridge stopped" | Check *Korè Device Bridge* in **Services** |
| A reader is missing | Unplug it and plug it in. Check that Windows shows it under *Smart card readers* |
| The cloud can't reach the office | Attendance carries on. Check the internet, then the server's page in the cloud |

Logs are in `C:\ProgramData\Kore Office\logs`. The cloud tells the people who manage office servers when an office can't be reached for 10 minutes, its disk is over 90% full, a device in use is lost, or events have been stuck for an hour.

## Updates
Run the newer installer and choose **Update or repair**. It keeps a copy of the records first. If the new version doesn't start, the old one is put back with those records.

## Backups
The office server copies its records every day into `C:\ProgramData\Kore Office\office\backups` and keeps 14 copies. If the main file is damaged it goes back to the newest good copy by itself, then collects what is missing from the cloud. Events recorded since that copy and not yet sent are lost, so include `C:\ProgramData\Kore Office` in the company's own backups as well. Those backups must be protected: they include this server's private key.

## Replace the computer
1. In the cloud, open the server's page and choose **Move to another computer**. You get a new pairing code.
2. Install on the new computer and type the code.
3. Before you wipe the old one, check that it has sent everything.

If a computer is stolen, choose **Remove this server** at once. It can no longer connect. Then add a new one.

## What is installed where
| Place | What |
|---|---|
| `C:\Program Files\Kore Office` | The programs, including their own copy of Node |
| `C:\ProgramData\Kore Office` | Records, settings, certificate and logs. Only administrators and the two services can open it |
| Services `KoreOfficeServer`, `KoreDeviceBridge` | Each runs as its own Windows account with no other rights |
| Firewall rule *Kore Office Server* | The office network only, on private and work networks |

## Build the installer
On 64-bit Windows, from this folder: `pnpm installer:windows`. The file appears in `installer/windows/dist`. Sign it with your company's code signing certificate before you hand it out.

## Linux
Not packaged yet. It follows once Windows has been proven.
