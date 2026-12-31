import { areaFolderKey, type DistrictManagerBoard } from "@/lib/recruitment/district-manager-folders";
import type { SentForPosition } from "@/lib/recruitment/types";
import type { SuggestionInput } from "@/lib/recruitment/position-suggestion";
import type { VacancyOption } from "@/lib/recruitment/vacancy-options";
import { statedSeatQueueMatch } from "@/lib/recruitment/vacancy-seat-queue";

/**
 * THE OPEN SEAT A CV IS SENT FOR WHEN THE RECRUITER NAMED ONLY A MANAGER AND A FOLDER.
 *
 * The recruitment workspace's "Send to a manager" posts the manager and the folder and never a position, and
 * booking a district manager's interview posts the area and the job in words. So none of the 52 sends on
 * production named its seat (31 Dec 2026), and nothing could say which open seats had a CV with a manager.
 * Nobody has to be asked: the shelf knows its LINE, the folder is the AREA, and line plus area is one seat.
 *
 * Only a single answer counts. Two open vacancies on one line and area, a folder no open vacancy matches, a CV
 * for another kind of job (a district manager's application filed in an area folder), or words that name
 * another place or job all answer null, and the send goes out exactly as before.
 *
 * PURE: no database here. `sendCandidatesToManager` hands it the shelf and the open vacancies.
 */
export function openSeatForFolder(input: {
  boards: readonly DistrictManagerBoard<unknown>[];
  candidate: SuggestionInput;
  folder: string | null;
  vacancies: readonly VacancyOption[];
  /** What the send said in words, when it said anything. A seat that contradicts them is not the answer. */
  words?: Pick<SentForPosition, "areaName" | "jobTitle"> | null;
}): VacancyOption | null {
  const area = areaFolderKey(input.folder);
  if (!area) return null;
  const lines = new Set(
    input.boards
      .filter((board) => board.folders.some((folder) => folder.kind === "area" && areaFolderKey(folder.areaName) === area))
      .map((board) => areaFolderKey(board.lineName))
      .filter(Boolean),
  );
  const seats = input.vacancies.filter(
    (vacancy) => areaFolderKey(vacancy.areaName) === area && lines.has(areaFolderKey(vacancy.lineName)),
  );
  if (seats.length !== 1) return null;
  const saidElse = (said: string | null | undefined, seat: string | null) =>
    Boolean(areaFolderKey(said)) && areaFolderKey(said) !== areaFolderKey(seat);
  if (saidElse(input.words?.areaName, seats[0].areaName) || saidElse(input.words?.jobTitle, seats[0].jobTitle)) return null;
  // The one rule for "does this person's job fit this seat", with the folder as the stated place.
  return statedSeatQueueMatch({ ...input.candidate, folderKey: seats[0].areaName }, seats[0]) ? seats[0] : null;
}

/** The seat as it is stamped on a send — the same five words `resolveSentForPosition` writes for a picked one. */
export function positionOfSeat(seat: VacancyOption): SentForPosition {
  return {
    areaName: seat.areaName,
    jobTitle: seat.jobTitle,
    lineName: seat.lineName,
    regionName: seat.regionName,
    vacancyId: seat.id,
  };
}
