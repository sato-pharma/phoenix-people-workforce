---
name: hr-premium-identity-skill-header-needs-quotes
description: The repo copy of the hr-premium-identity skill has invalid YAML in its description; quote it in the next PR that touches .claude/
metadata:
  node_type: memory
  type: project
  originSessionId: 7e92d1f7-ecf1-4991-b6e5-b95a6ab56f5f
  modified: 2026-12-14T09:46:51.728Z
---

`.claude/skills/hr-premium-identity/SKILL.md` (checked in) has an unquoted `description:` containing "added: a", so strict YAML fails at line 2 (js-yaml: "bad indentation of a mapping entry"). Claude Code recovers it today; strict readers drop the whole header. The user copy `~/.claude/skills/hr-premium-identity/SKILL.md` was fixed on 2026-12-14 (/doctor) by wrapping the value in double quotes (JSON.stringify), value unchanged.

**Why:** The fix alone would be a small `.claude/`-only PR, which the owner's rules park. It also needs the cloud-mirror refresh (bash-guard C20).
**How to apply:** In the next PR that already touches `.claude/`, apply the same one-line quote to the repo copy and check that it parses. Then delete this note.
