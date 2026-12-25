"use client";

/**
 * The portal landing's client cards that are NOT part of the page's own download (owner, 19 Dec 2026: "shrink the
 * Today tab for weak signal").
 *
 * 🔴 WHY THIS FILE EXISTS. The landing is ONE page for every role, so every client card any role's home draws was in
 * one file every phone downloaded before its page could answer a tap: a rep on a weak signal downloaded the hiring
 * manager's interview card, the Marketing Manager's inbox and the managers' CV folders row, none of which his home
 * ever shows, plus the map code before his day. Measured on the dev build that day, those four were about 30% of the
 * landing's own code. Each is now its own small download, asked for only by the page that draws it:
 *
 *   · the map, by the four homes that carry My map (rep, district, regional, national), while the server's picture
 *     of it stays on screen until it arrives;
 *   · the interview card, the inbox and the CV folders row, only by the roles that see them;
 *   · the save and share beside a rep's rank, only by a rep who holds one.
 *
 * The server still renders each one in full, so nothing blinks; only the code moves. A server component imports the
 * card from HERE, never from its own file (`tests/portal-landing-light-open.test.ts` holds that).
 */

import dynamic from "next/dynamic";

export const MyMapCardMap = dynamic(() => import("@/components/phoenix-crm/my-map/my-map-card-map").then((mod) => mod.MyMapCardMap));
export const MyInterviewsCard = dynamic(() => import("@/components/employee-portal/my-interviews-card").then((mod) => mod.MyInterviewsCard));
export const RepRankShare = dynamic(() => import("@/components/employee-portal/rep-rank-share").then((mod) => mod.RepRankShare));
export const MmInboxClient = dynamic(() => import("@/components/employee-portal/dashboards/mm-inbox-client").then((mod) => mod.MmInboxClient));
export const ManagerCvFoldersRow = dynamic(() =>
  import("@/components/employee-portal/dashboards/manager-cv-folders-row").then((mod) => mod.ManagerCvFoldersRow),
);
