---
name: spare-chaos-disk-stays-unmounted-after-a-crash
description: "After an unclean shutdown the spare's CHAOS NTFS disk (/mnt/chaos) comes back dirty and ntfs3 refuses to mount it; fix with ntfsfix -d"
metadata:
  node_type: memory
  type: reference
  originSessionId: 453ea57a-dd73-4add-b162-dfd4bcdd8216
  modified: 2026-12-14T05:45:40.856Z
---

The spare laptop crashed at about 07:08 Cairo on 14 Dec 2026, with no shutdown entry in the log. When it came back, `/mnt/chaos` (the CHAOS NTFS partition, `/dev/nvme0n1p6`) was not mounted. dmesg said: `volume is dirty and "force" flag is not set`. The fstab entry has `nofail`, so the boot carried on silently with the empty mount-point directory.

What this did:
- Anything stored on `/mnt/chaos` looked gone, including the rescued files in `/mnt/chaos/salvage`.
- Space checks on that path read the root disk instead.

Fix: run `sudo ntfsfix -d /dev/nvme0n1p6`, then `sudo mount /mnt/chaos`. Nothing was lost; all 3,270 rescued files were present.

After any spare reboot, run `findmnt /mnt/chaos` before trusting a path under it.

Related: [[transcribe-on-the-spare-never-locally]]
