---
name: the-ubuntu-boot-stick-is-the-kingston-since-2026-11-28
description: "Since 28 Nov 2026 the spare's Ubuntu boot stick is the Kingston DataTraveler (G: ESD-USB FAT32 + I: USB FILES exFAT), not the 500 GB external drive"
metadata:
  node_type: memory
  type: project
  originSessionId: 65541cbb-07f5-4095-9e46-6c07be4ce630
  modified: 2026-11-28T15:46:50.965Z
---

Owner, 28 Nov 2026 17:30 Cairo: "move the ubuntu boot to G from the connected usb", meaning the USB hard drive used to set up the spare. That 500 GB external drive was not plugged in, so the Kingston DataTraveler 3.0 stick (serial 4EC4E4D1F4B9) was rebuilt from `Downloads\ubuntu-26.04.1-live-server-amd64.iso`:
- Partition 1: 31.25 GB FAT32 **ESD-USB** (G:), which holds the 834 ISO files. grub.cfg carries `efi_no_storage_paranoia`, the `phoenix/` folder has fix.sh, wifi-join and rejoin.sh (from `~/.claude/scripts/spare-netfix.sh`, `spare-wifi-join.sh`, `spare-wifi-rejoin.sh`), and there is NO autoinstall file. `sudo mount -L ESD-USB /mnt; sudo bash /mnt/phoenix/fix.sh` still works.
- Partition 2: 26.5 GB exFAT **USB FILES** (I:), which holds his 258 old stick files (attendance-agent zips, ZKTime5.0). A backup is in `D:\USB backups\Kingston stick G 2026-11-28`.
- The script and log are in `~/.claude/docs/usb-ubuntu-stick-2026-11-28/`. Traps: Clear-Disk leaves the disk GPT (use Set-Disk MBR), and an empty removable stick keeps a size-0 placeholder volume on its letter (free it with `mountvol G: /D`).
- The old external drive was NOT touched, because its data recovery is pending; see [[external-drive-partition-recovery-2026-11-20]]. If both are plugged into the spare at once, two volumes share the label ESD-USB.

Related: [[the-spare-laptop-was-reinstalled-2026-11-20]].
