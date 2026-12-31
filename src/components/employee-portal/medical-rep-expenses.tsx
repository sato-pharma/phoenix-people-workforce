"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  CalendarDays,
  Download,
  FileSpreadsheet,
  FileText,
  ListFilter,
  type LucideIcon,
  MapPin,
  ReceiptText,
  Search,
  Send,
  TrainFront,
  Upload,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  PortalEmptyState,
  PortalSection,
  PortalSegmentedTabs,
} from "@/components/employee-portal/portal-primitives";
import {
  EXPENSE_PLACES_ENDPOINT,
  PlacesAutocompleteInput,
} from "@/components/outstation/places-autocomplete-input";
import { Input } from "@/components/ui/input";
import { LoadingSpinner } from "@/components/ui/loading-state";
import type { OutstationExpenseRequest, OutstationNoTicketFare } from "@/lib/outstation/types";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { todayInCairo } from "@/lib/date-only";
import { stableEnGbFormatter } from "@/lib/format/cairo-datetime";
import { stableCurrencyFormatter } from "@/lib/format/stable-currency";
import { cn } from "@/lib/utils";
import { FormField } from "@/components/ui/form-kit";
import {
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { dataUrlToBlob, prepareTicketAttachment } from "@/components/outstation/prepare-ticket-attachment";
import { readFailureMessage } from "@/lib/http/connection-words";
import {
  MEDICAL_REP_MAX_PHOTOS,
  MEDICAL_REP_MIN_PHOTOS,
  MEDICAL_REP_OTHER_MAX_FILES,
  isSameMedicalRepFile,
  medicalRepOtherFileProblem,
  medicalRepOtherMissing,
  medicalRepPhotoProblem,
  medicalRepTravelingMissing,
  type MedicalRepExpenseKind,
} from "@/lib/outstation/medical-rep-expenses";
import { BreakableCode } from "@/components/ui/breakable-code";

/** One photo on the form: the shrunk JPEG that is sent, and a local preview of it. */
type PickedPhoto = { bytes: Uint8Array; file: File; key: string; previewUrl: string };

/**
 * The file's content — or a refusal when it is already on the form. Read after shrinking, so one photo
 * picked twice compares equal whatever name the phone gave it.
 */
async function readNewFile(
  ready: File,
  pickedName: string,
  already: ReadonlyArray<{ bytes: Uint8Array }>,
  noun: "file" | "photo",
): Promise<Uint8Array> {
  const bytes = new Uint8Array(await ready.arrayBuffer());
  if (already.some((earlier) => isSameMedicalRepFile(earlier.bytes, bytes))) {
    throw new Error(`"${pickedName}" is already added. Choose a different ${noun}.`);
  }
  return bytes;
}

/**
 * One picked photo, shrunk to a JPEG in the browser (the submit wizard's own helper), so two to
 * six camera shots fit the proxy's 10 MB body and a HEIC or WebP arrives as a type the server
 * stores. The shrunk JPEG is decoded in place: a fetch() of its data: address is refused by the
 * app's security policy with "Failed to fetch" (17 Nov 2026), see dataUrlToBlob.
 */
async function shrinkPhoto(file: File): Promise<File> {
  const prepared = await prepareTicketAttachment(file);
  const blob = dataUrlToBlob(prepared.dataUrl);
  return new File([blob], prepared.name, { type: blob.type || "image/jpeg" });
}

/** One invoice file on the Other form: a shrunk JPEG photo, or a PDF sent as it is. */
type PickedInvoice = { bytes: Uint8Array; file: File; isPdf: boolean; key: string; previewUrl: string | null };

/** An Other claim (owner, 2026-11-23): an invoice he paid, with no destination and no tickets. */
function isOtherRequest(request: OutstationExpenseRequest) {
  return request.expenseType === "other";
}

/** A trip with no ticket (owner, 2026-12-15), paid the fixed train fare. */
function isNoTicketRequest(request: OutstationExpenseRequest) {
  return request.transportationType === "no_ticket";
}

function requestTypeLabel(request: OutstationExpenseRequest) {
  if (isOtherRequest(request)) return "Other";
  return isNoTicketRequest(request) ? "Traveling (no ticket)" : "Traveling";
}

/** Where a No-ticket trip's fixed fare stands while the rep fills the form. */
type FareQuote =
  | { status: "none" }
  | { status: "loading" }
  | { fare: OutstationNoTicketFare; status: "priced" }
  | { reason: string; status: "refused" };

/**
 * The fixed train fare, read-only — the same fare a district manager's No-ticket trip is paid. Shown,
 * never typed: the server works it out again when the claim is sent.
 */
function NoTicketFarePanel({ destination, onRetry, quote }: { destination: string; onRetry: () => void; quote: FareQuote }) {
  return (
    <section
      aria-label="Train fare"
      aria-live="polite"
      className={`grid gap-2 rounded-none border border-slate-200 bg-slate-50 p-4 ${adminSoftDepthClassName}`}
    >
      {quote.status === "priced" ? (
        <>
          <p className="text-base font-black text-slate-950">
            {egp(quote.fare.totalFare)} <span className="text-sm font-semibold text-slate-600">there and back</span>
          </p>
          <p className="break-words text-sm font-semibold text-slate-700">
            {quote.fare.fromStation} → {quote.fare.toStation} · second-class AC train · {egp(quote.fare.oneWayFare)} each way
          </p>
          <p className="break-words text-sm text-slate-600">
            For your trip to <span dir="auto">{destination}</span>.
          </p>
          {quote.fare.nearestHadNoTrain ? (
            <p className="text-sm text-slate-600">
              No direct second-class AC train runs between your nearest stations, so the nearest stations that have one are used.
            </p>
          ) : null}
          <p className="text-xs font-semibold text-slate-500">
            Set by Phoenix from the railway fares. It cannot be changed.
          </p>
        </>
      ) : quote.status === "loading" ? (
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-600">
          <LoadingSpinner /> Working out the train fare…
        </p>
      ) : quote.status === "refused" ? (
        <>
          <p className="break-words text-sm font-semibold text-amber-800">{quote.reason}</p>
          <button className={cn(phxButtonGhostClassName, "justify-self-start")} onClick={onRetry} type="button">
            Try again
          </button>
        </>
      ) : (
        <p className="text-sm text-slate-600">
          Choose the destination in “To”. Phoenix then shows the lowest second-class AC train fare from your home, there and back.
        </p>
      )}
    </section>
  );
}

function looksLikePhoto(file: File) {
  return file.type.startsWith("image/") || (!file.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name));
}


type ActiveTab = "submit" | "history";
type ExpenseStatusFilter = "all" | "submitted" | "approved" | "declined";
type ExpenseOrder = "newest" | "oldest" | "highest_total" | "lowest_total" | "destination";

const expenseExcelHeaders = [
  "Request ID",
  "Type",
  "Employee Name",
  "HR ID",
  "Role",
  "From",
  "To",
  "From Date",
  "To Date",
  "Go Ticket Amount",
  "Return Ticket Amount",
  "Total Ticket Amount",
  "Status",
  "Attachment Count",
  "Note",
  "Submitted At",
];

function egp(value: number) {
  return stableCurrencyFormatter("en-US", {
    currency: "EGP",
    maximumFractionDigits: 0,
    style: "currency",
  }).format(Number.isFinite(value) ? value : 0);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return stableEnGbFormatter({
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function normalizeStatus(value: string) {
  const normalized = value.toLowerCase();
  if (normalized.includes("approve") || normalized.includes("confirm")) return "Approved";
  if (normalized.includes("reject") || normalized.includes("decline")) return "Declined";
  return "Submitted";
}

function statusVariant(status: string): "success" | "danger" | "warning" {
  const normalized = normalizeStatus(status);
  if (normalized === "Approved") return "success";
  if (normalized === "Declined") return "danger";
  return "warning";
}

function ReadOnlyField({
  icon: Icon,
  value,
}: {
  icon: LucideIcon;
  value: string;
}) {
  // Wraps, never clips: a home address or a long name does not fit a ~240px phone field on one line,
  // and the card around it is overflow-hidden, so a one-line value was cut off mid-word.
  return (
    <div className={`flex min-h-12 min-w-0 items-center gap-2 rounded-none border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 ${adminSoftDepthClassName}`}>
      <Icon className="h-4 w-4 shrink-0 text-orange-500" />
      <span className="min-w-0 break-words" dir="auto">{value}</span>
    </div>
  );
}

function getRequestKey(request: OutstationExpenseRequest) {
  return `${request.id}-${request.createdAt}`;
}

function requestTotal(request: OutstationExpenseRequest) {
  return request.ticketAmount || request.claimedTotalAmount || 0;
}

function requestFromLabel(request: OutstationExpenseRequest) {
  const value = [
    request.residenceAddress,
    request.residenceCity,
    request.residenceArea,
  ]
    .map((item) => String(item ?? "").trim())
    .filter(Boolean)
    .join(" - ");

  return value || "Residence";
}

function tripDatesLabel(request: OutstationExpenseRequest) {
  if (isOtherRequest(request)) return formatDate(request.tripStartDate);
  return `${formatDate(request.tripStartDate)} – ${formatDate(request.tripEndDate)}`;
}

function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function requestTimestamp(request: OutstationExpenseRequest) {
  const value = request.submittedAt || request.createdAt || request.tripStartDate;
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.getTime() : 0;
}

function excelText(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function rowsForExpenseWorkbook(rows: OutstationExpenseRequest[], fallbackEmployeeName: string) {
  return rows.map((request) => ({
    "Attachment Count": request.attachmentCount,
    "Employee Name": excelText(request.employeeName || fallbackEmployeeName),
    "From": excelText(requestFromLabel(request)),
    "From Date": excelText(formatDate(request.tripStartDate)),
    "Go Ticket Amount": request.goTicketAmount,
    "HR ID": excelText(request.employeeHrId),
    "Note": excelText(request.notes ?? ""),
    "Request ID": `MR-${request.id}`,
    "Return Ticket Amount": request.returnTicketAmount,
    "Role": excelText(request.employeeRole),
    "Status": normalizeStatus(request.status),
    "Submitted At": excelText(formatDate(request.submittedAt || request.createdAt)),
    "Type": requestTypeLabel(request),
    "To": excelText(request.toLabel ?? ""),
    "To Date": excelText(formatDate(request.tripEndDate)),
    "Total Ticket Amount": requestTotal(request),
  }));
}

async function downloadExpenseWorkbook(rows: OutstationExpenseRequest[], fallbackEmployeeName: string) {
  // Lazy-load exceljs (~1MB) only when an export is triggered, keeping it out
  // of this client component's initial bundle.
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Expense Input");
  const widths = [14, 12, 28, 14, 18, 34, 34, 14, 14, 18, 20, 20, 14, 18, 42, 16];
  sheet.columns = expenseExcelHeaders.map((header, index) => ({
    header,
    key: header,
    width: widths[index],
  }));
  sheet.addRows(rowsForExpenseWorkbook(rows, fallbackEmployeeName));

  const output = await workbook.xlsx.writeBuffer();
  const blob = new Blob([output], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  // Cairo's calendar day, not UTC's: between midnight and 02:59 Cairo the UTC date is still yesterday.
  link.download = `phoenix-medical-rep-expenses-${todayInCairo()}.xlsx`;
  link.click();
  window.URL.revokeObjectURL(url);
}

/** The house segmented-tab button (the same look as the Phoenix CRM space tabs). */
function tabButtonClassName(active: boolean) {
  return cn(
    "flex min-h-10 min-w-0 items-center justify-center gap-2 px-3 py-2 text-center text-sm font-bold leading-tight transition",
    active ? "bg-white text-orange-700 shadow-sm" : "text-slate-600 hover:bg-white/70",
  );
}

export function MedicalRepExpensesWorkspace({
  canSubmit,
  canSubmitOther,
  employeeName,
  initialRequests,
  residenceSummary,
}: {
  /** Traveling: the permission AND a home address on file — every trip starts from it. */
  canSubmit: boolean;
  /** Other: the permission alone — an invoice travels nowhere, so no home address is needed. */
  canSubmitOther: boolean;
  employeeName: string;
  initialRequests: OutstationExpenseRequest[];
  residenceSummary: string;
}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("submit");
  // Traveling is the form as it always was; Other is an invoice he paid (owner, 2026-11-23).
  const [kind, setKind] = useState<MedicalRepExpenseKind>("traveling");
  const [expenseDate, setExpenseDate] = useState("");
  const [otherAmount, setOtherAmount] = useState("");
  const [otherNotes, setOtherNotes] = useState("");
  const [invoices, setInvoices] = useState<PickedInvoice[]>([]);
  const [invoiceInputKey, setInvoiceInputKey] = useState(0);
  const [isPreparingInvoices, setIsPreparingInvoices] = useState(false);
  const [requests, setRequests] = useState(initialRequests);
  const [tripStartDate, setTripStartDate] = useState("");
  const [tripEndDate, setTripEndDate] = useState("");
  const [toLocation, setToLocation] = useState("");
  // The Google place id behind `toLocation`. Empty until a suggestion is actually chosen, which
  // is what separates a resolved place from whatever the rep happened to type.
  const [toPlaceId, setToPlaceId] = useState("");
  const [notes, setNotes] = useState("");
  const [goTicketAmount, setGoTicketAmount] = useState("");
  const [returnTicketAmount, setReturnTicketAmount] = useState("");
  // Ticket is the form as it always was; No ticket is paid the fixed train fare (owner, 2026-12-15).
  const [noTicket, setNoTicket] = useState(false);
  const [fareQuote, setFareQuote] = useState<FareQuote>({ status: "none" });
  // The latest fare asked for: a slow answer for a place he has since changed is dropped.
  const fareRequestRef = useRef(0);
  const amWorkload = "";
  const pmWorkload = "";
  const [attachments, setAttachments] = useState<PickedPhoto[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [isPreparingPhotos, setIsPreparingPhotos] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Why a picked file was not added, shown beside the picker: the page's own message can be off a phone's screen. */
  const [pickRefusal, setPickRefusal] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ExpenseStatusFilter>("all");
  const [orderBy, setOrderBy] = useState<ExpenseOrder>("newest");

  const fixedFare = fareQuote.status === "priced" ? fareQuote.fare : null;
  const ticketTotal = useMemo(
    () => (noTicket ? (fixedFare?.totalFare ?? 0) : Number(goTicketAmount || 0) + Number(returnTicketAmount || 0)),
    [fixedFare, goTicketAmount, noTicket, returnTicketAmount],
  );

  /** Asks the server for the fixed fare to a chosen place. Called by his own press, never by an effect. */
  async function loadFare(placeId: string) {
    const requestId = ++fareRequestRef.current;
    if (!placeId) {
      setFareQuote({ status: "none" });
      return;
    }
    setFareQuote({ status: "loading" });
    let next: FareQuote;
    try {
      const response = await fetch(`/api/outstation/medical-rep-no-ticket-fare?placeId=${encodeURIComponent(placeId)}`);
      const payload = (await response.json()) as { fare?: OutstationNoTicketFare; message?: string };
      next =
        response.ok && payload.fare
          ? { fare: payload.fare, status: "priced" }
          : { reason: payload.message ?? "The train fare could not be worked out.", status: "refused" };
    } catch {
      next = { reason: "The train fare could not be worked out. Check your connection.", status: "refused" };
    }
    if (fareRequestRef.current === requestId) setFareQuote(next);
  }

  function chooseTicketMode(nextNoTicket: boolean) {
    if (nextNoTicket === noTicket) return;
    setNoTicket(nextNoTicket);
    setMessage(null);
    void loadFare(nextNoTicket ? toPlaceId : "");
  }

  const filteredRequests = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const nextRows = requests.filter((request) => {
      const normalizedStatus = normalizeStatus(request.status).toLowerCase();
      const statusMatches = statusFilter === "all" || normalizedStatus === statusFilter;
      const searchText = [
        `MR-${request.id}`,
        employeeName,
        request.employeeName,
        request.employeeHrId,
        request.employeeRole,
        requestFromLabel(request),
        request.toLabel,
        request.notes,
        normalizeStatus(request.status),
      ]
        .join(" ")
        .toLowerCase();

      return statusMatches && (!normalizedQuery || searchText.includes(normalizedQuery));
    });

    return nextRows.sort((left, right) => {
      if (orderBy === "oldest") return requestTimestamp(left) - requestTimestamp(right);
      if (orderBy === "highest_total") return requestTotal(right) - requestTotal(left);
      if (orderBy === "lowest_total") return requestTotal(left) - requestTotal(right);
      if (orderBy === "destination") return (left.toLabel ?? "").localeCompare(right.toLabel ?? "");
      return requestTimestamp(right) - requestTimestamp(left);
    });
  }, [employeeName, orderBy, query, requests, statusFilter]);

  const filteredTotal = useMemo(
    () => filteredRequests.reduce((total, request) => total + requestTotal(request), 0),
    [filteredRequests],
  );

  // AT LEAST TWO PHOTOS, EVERY ONE AN IMAGE (owner, 2026-11-11: "upload photo or multiple and all
  // required", answered "Minimum two photos"). The same function the server refuses with, so the
  // button never lets through what the server would then send back. With No ticket the photos are
  // optional (owner, 2026-12-27).
  const photoProblem = medicalRepPhotoProblem(
    attachments.map((photo) => ({ contentType: photo.file.type })),
    { noTicket },
  );

  // Other: the invoice check is the same function the server refuses with.
  const invoiceProblem = medicalRepOtherFileProblem(
    invoices.map((invoice) => ({ contentType: invoice.file.type, size: invoice.file.size })),
  );
  const otherAmountValue = Number(otherAmount || 0);
  const today = todayInCairo();

  // THE BUTTON IS DERIVED FROM THE LIST THAT NAMES WHAT IS MISSING (owner, 2026-12-27: "show what is
  // missing beside the grey Submit Expense button"). Never add a condition beside it: add it to the list.
  const missing =
    kind === "other"
      ? medicalRepOtherMissing({
          amount: otherAmountValue,
          canSubmit: canSubmitOther,
          expenseDate,
          files: invoices.map((invoice) => ({ contentType: invoice.file.type, size: invoice.file.size })),
          notes: otherNotes,
          today,
        })
      : medicalRepTravelingMissing({
          canSubmit,
          fare: fareQuote.status,
          noTicket,
          notes,
          photos: attachments.map((photo) => ({ contentType: photo.file.type })),
          ticketTotal,
          toLocation,
          tripEndDate,
          tripStartDate,
        });
  const isPreparingFiles = kind === "other" ? isPreparingInvoices : isPreparingPhotos;
  const canSend = missing.length === 0 && !isSubmitting && !isPreparingFiles;
  const formTotal = kind === "other" ? otherAmountValue : ticketTotal;

  /** Adds invoice files — a photo is shrunk to a JPEG, a PDF goes as it is (the wizard's own helper). */
  async function addInvoices(files: FileList | null) {
    const picked = files ? Array.from(files) : [];
    if (picked.length === 0) return;
    setIsPreparingInvoices(true);
    setMessage(null);
    setPickRefusal(null);
    let refusal: string | null = null;
    const added: PickedInvoice[] = [];
    try {
      const room = Math.max(0, MEDICAL_REP_OTHER_MAX_FILES - invoices.length);
      for (const file of picked) {
        if (added.length >= room) {
          refusal ??= `At most ${MEDICAL_REP_OTHER_MAX_FILES} files can be attached. The first ${MEDICAL_REP_OTHER_MAX_FILES} were kept.`;
          continue;
        }
        try {
          const prepared = await prepareTicketAttachment(file);
          const blob = dataUrlToBlob(prepared.dataUrl);
          const isPdf = blob.type === "application/pdf";
          const ready = new File([blob], prepared.name, { type: blob.type || "image/jpeg" });
          const bytes = await readNewFile(ready, file.name, [...invoices, ...added], "file");
          added.push({
            bytes,
            file: ready,
            isPdf,
            key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            previewUrl: isPdf ? null : URL.createObjectURL(ready),
          });
        } catch (error) {
          refusal ??= readFailureMessage(error, `"${file.name}" could not be added.`);
        }
      }
      setInvoices((current) => [...current, ...added].slice(0, MEDICAL_REP_OTHER_MAX_FILES));
      setPickRefusal(refusal);
    } finally {
      setIsPreparingInvoices(false);
      setInvoiceInputKey((value) => value + 1);
    }
  }

  function removeInvoice(key: string) {
    setPickRefusal(null);
    setInvoices((current) => {
      const gone = current.find((invoice) => invoice.key === key);
      if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
      return current.filter((invoice) => invoice.key !== key);
    });
  }

  /** Adds the picked photos to the ones already on the form — one at a time or several at once. */
  async function addPhotos(files: FileList | null) {
    const picked = files ? Array.from(files) : [];
    if (picked.length === 0) return;
    setIsPreparingPhotos(true);
    setMessage(null);
    setPickRefusal(null);
    let refusal: string | null = null;
    const added: PickedPhoto[] = [];
    try {
      const room = Math.max(0, MEDICAL_REP_MAX_PHOTOS - attachments.length);
      for (const file of picked) {
        if (!looksLikePhoto(file)) {
          refusal ??= `"${file.name}" is not a photo. Choose a photo (JPG or PNG).`;
          continue;
        }
        if (added.length >= room) {
          refusal ??= `At most ${MEDICAL_REP_MAX_PHOTOS} photos can be attached. The first ${MEDICAL_REP_MAX_PHOTOS} were kept.`;
          continue;
        }
        try {
          const shrunk = await shrinkPhoto(file);
          const bytes = await readNewFile(shrunk, file.name, [...attachments, ...added], "photo");
          added.push({
            bytes,
            file: shrunk,
            key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            previewUrl: URL.createObjectURL(shrunk),
          });
        } catch (error) {
          refusal ??= readFailureMessage(error, `"${file.name}" could not be added.`);
        }
      }
      setAttachments((current) => [...current, ...added].slice(0, MEDICAL_REP_MAX_PHOTOS));
      setPickRefusal(refusal);
    } finally {
      setIsPreparingPhotos(false);
      // A new key clears the picker, so choosing the SAME photo again still fires change.
      setFileInputKey((value) => value + 1);
    }
  }

  function removePhoto(key: string) {
    setPickRefusal(null);
    setAttachments((current) => {
      const gone = current.find((photo) => photo.key === key);
      if (gone) URL.revokeObjectURL(gone.previewUrl);
      return current.filter((photo) => photo.key !== key);
    });
  }

  async function submitExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (!canSend) {
      setMessage(missing.length > 0 ? `Still missing: ${missing.join(" · ")}` : "Your files are still being added.");
      return;
    }

    const formData = new FormData();
    if (kind === "other") {
      formData.set("kind", "other");
      formData.set("expenseDate", expenseDate);
      formData.set("amount", otherAmount);
      formData.set("notes", otherNotes);
      invoices.forEach((invoice) => formData.append("attachments", invoice.file));
    } else {
      formData.set("kind", "traveling");
      formData.set("tripStartDate", tripStartDate);
      formData.set("tripEndDate", tripEndDate);
      formData.set("toLocation", toLocation);
      formData.set("toPlaceId", toPlaceId);
      formData.set("notes", notes);
      formData.set("ticketMode", noTicket ? "no_ticket" : "ticket");
      if (!noTicket) {
        formData.set("goTicketAmount", goTicketAmount);
        formData.set("returnTicketAmount", returnTicketAmount);
      }
      formData.set("amWorkload", amWorkload || "0");
      formData.set("pmWorkload", pmWorkload || "0");
      attachments.forEach((photo) => formData.append("attachments", photo.file));
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/outstation/medical-rep-expenses", {
        body: formData,
        method: "POST",
      });
      const payload = await response.json();
      if (!response.ok) {
        setMessage(payload.message ?? "Unable to submit expense.");
        return;
      }

      setRequests((current) => [payload.request as OutstationExpenseRequest, ...current]);
      if (kind === "other") {
        setExpenseDate("");
        setOtherAmount("");
        setOtherNotes("");
        invoices.forEach((invoice) => {
          if (invoice.previewUrl) URL.revokeObjectURL(invoice.previewUrl);
        });
        setInvoices([]);
        setInvoiceInputKey((value) => value + 1);
        setPickRefusal(null);
        setMessage("Expense submitted. It waits for the system administrator to approve or reject it.");
        setActiveTab("history");
        return;
      }
      setTripStartDate("");
      setTripEndDate("");
      setToLocation("");
      setToPlaceId("");
      setNotes("");
      setGoTicketAmount("");
      setReturnTicketAmount("");
      setNoTicket(false);
      void loadFare("");
      attachments.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
      setAttachments([]);
      setFileInputKey((value) => value + 1);
      setPickRefusal(null);
      setMessage("Expense submitted.");
      setActiveTab("history");
    } catch {
      setMessage("Unable to submit expense.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Two tabs side by side at every width — they fit a 360px phone, so they never stack. */}
      <PortalSegmentedTabs className="grid grid-cols-2">
        <button
          aria-pressed={activeTab === "submit"}
          className={tabButtonClassName(activeTab === "submit")}
          onClick={() => setActiveTab("submit")}
          type="button"
        >
          <ReceiptText className="h-4 w-4 shrink-0" />
          Submit Expense
        </button>
        <button
          aria-pressed={activeTab === "history"}
          className={tabButtonClassName(activeTab === "history")}
          onClick={() => setActiveTab("history")}
          type="button"
        >
          <FileSpreadsheet className="h-4 w-4 shrink-0" />
          History
        </button>
      </PortalSegmentedTabs>

      {message ? (
        <div className="rounded-none border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm">
          {message}
        </div>
      ) : null}

      {activeTab === "submit" ? (
        <PortalSection
          eyebrow="Submit Expense"
          title={kind === "other" ? "Other expense" : "Traveling request"}
        >
          <form aria-busy={isSubmitting} onSubmit={submitExpense}>
            {/* md, not lg: a tablet (768–1023px) has room for the paired fields, and the same grid
                already fits the ~636px content column at 1024px with the sidebar open. */}
            <div className="grid gap-5 p-4 sm:p-6 md:grid-cols-6">
              <div className="md:col-span-3">
                <FormField label="Employee">
                  <ReadOnlyField icon={ReceiptText} value={employeeName} />
                </FormField>
              </div>

              {/* Traveling or Other (owner, 2026-11-23). Other is an invoice he paid: no destination,
                  no tickets — a date, the amount, a comment and the file. Two buttons side by side
                  at every width; they fit a 360px phone. */}
              <div className="md:col-span-3">
                <FormField label="Type">
                  <PortalSegmentedTabs className="grid min-h-12 grid-cols-2">
                    <button
                      aria-pressed={kind === "traveling"}
                      className={tabButtonClassName(kind === "traveling")}
                      onClick={() => {
                        setKind("traveling");
                        setMessage(null);
                        setPickRefusal(null);
                      }}
                      type="button"
                    >
                      <MapPin className="h-4 w-4 shrink-0" />
                      Traveling
                    </button>
                    <button
                      aria-pressed={kind === "other"}
                      className={tabButtonClassName(kind === "other")}
                      onClick={() => {
                        setKind("other");
                        setMessage(null);
                        setPickRefusal(null);
                      }}
                      type="button"
                    >
                      <FileText className="h-4 w-4 shrink-0" />
                      Other
                    </button>
                  </PortalSegmentedTabs>
                </FormField>
              </div>

              {kind === "other" ? (
                <>
                  <div className="md:col-span-3">
                    <FormField label="Date">
                      <Input
                        max={today}
                        onChange={(event) => setExpenseDate(event.target.value)}
                        required
                        type="date"
                        value={expenseDate}
                      />
                    </FormField>
                  </div>

                  <div className="md:col-span-3">
                    <FormField label="Invoice amount (EGP)">
                      <Input
                        inputMode="decimal"
                        min="0"
                        onChange={(event) => setOtherAmount(event.target.value)}
                        placeholder="The total on the invoice"
                        required
                        step="0.01"
                        type="number"
                        value={otherAmount}
                      />
                    </FormField>
                  </div>

                  <div className="md:col-span-6">
                    <FormField label="Invoice or receipt (PDF or photo)">
                      <label
                        className={cn(
                          "flex min-h-12 items-center justify-center gap-2 rounded-none border border-dashed border-orange-300 bg-orange-50 px-4 text-sm font-bold text-orange-700 transition",
                          isPreparingInvoices || invoices.length >= MEDICAL_REP_OTHER_MAX_FILES
                            ? "cursor-not-allowed opacity-70"
                            : "cursor-pointer hover:bg-orange-100",
                        )}
                      >
                        {isPreparingInvoices ? <LoadingSpinner /> : <Upload className="h-4 w-4" />}
                        <span className="break-words">
                          {isPreparingInvoices
                            ? "Adding files…"
                            : invoices.length === 0
                              ? "Upload the invoice — PDF or photo"
                              : invoices.length >= MEDICAL_REP_OTHER_MAX_FILES
                                ? `${countLabel(invoices.length, "file", "files")} added`
                                : `${countLabel(invoices.length, "file", "files")} added — add more`}
                        </span>
                        <input
                          key={invoiceInputKey}
                          accept="image/*,application/pdf,.pdf"
                          className="hidden"
                          disabled={isPreparingInvoices || invoices.length >= MEDICAL_REP_OTHER_MAX_FILES}
                          multiple
                          onChange={(event) => void addInvoices(event.target.files)}
                          type="file"
                        />
                      </label>
                      {invoices.length > 0 ? (
                        <ul className="mt-2 grid grid-cols-3 gap-2">
                          {invoices.map((invoice, index) => (
                            <li className={`grid gap-1 border border-slate-200 bg-white p-1 ${adminSoftDepthClassName}`} key={invoice.key}>
                              {invoice.previewUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element -- a local blob preview, never a remote image */
                                <img
                                  alt={`Invoice ${index + 1}`}
                                  className="aspect-square w-full object-cover"
                                  src={invoice.previewUrl}
                                />
                              ) : (
                                <div className="flex aspect-square w-full flex-col items-center justify-center gap-1 bg-slate-50 p-2 text-center">
                                  <FileText className="h-6 w-6 shrink-0 text-orange-500" />
                                  <span className="[overflow-wrap:anywhere] text-xs font-semibold text-slate-700"><BreakableCode value={invoice.file.name} /></span>
                                </div>
                              )}
                              <button
                                className="min-h-8 text-xs font-bold text-orange-700 hover:underline"
                                onClick={() => removeInvoice(invoice.key)}
                                type="button"
                              >
                                Remove
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {pickRefusal ? (
                        <p className="mt-2 break-words text-sm font-semibold text-rose-700" role="alert">
                          {pickRefusal}
                        </p>
                      ) : null}
                      <p
                        className={cn(
                          "mt-2 text-sm font-semibold",
                          invoiceProblem ? "text-amber-800" : "text-emerald-700",
                        )}
                      >
                        {invoiceProblem ??
                          `${countLabel(invoices.length, "file", "files")} ready. You can add up to ${MEDICAL_REP_OTHER_MAX_FILES}.`}
                      </p>
                    </FormField>
                  </div>

                  <div className="md:col-span-6">
                    <FormField label="Comment">
                      <textarea
                        className={cn(phxTextareaClassName, "min-h-40")}
                        dir="auto"
                        onChange={(event) => setOtherNotes(event.target.value)}
                        placeholder="What did you pay for, and why?"
                        required
                        value={otherNotes}
                      />
                    </FormField>
                  </div>

                  <div className="md:col-span-6">
                    <p className="text-xs font-semibold text-slate-500">
                      An Other expense has no destination. It waits for the system administrator, who approves or rejects it.
                    </p>
                  </div>
                </>
              ) : (
                <>
              <div className="md:col-span-2">
                <FormField label="From">
                  <ReadOnlyField
                    icon={MapPin}
                    value={residenceSummary || "Residence not configured"}
                  />
                </FormField>
              </div>

              <div className="md:col-span-4">
                <FormField label={noTicket ? "Photos (optional)" : `Photos (at least ${MEDICAL_REP_MIN_PHOTOS})`}>
                  <label
                    className={cn(
                      "flex min-h-12 items-center justify-center gap-2 rounded-none border border-dashed border-orange-300 bg-orange-50 px-4 text-sm font-bold text-orange-700 transition",
                      isPreparingPhotos || attachments.length >= MEDICAL_REP_MAX_PHOTOS
                        ? "cursor-not-allowed opacity-70"
                        : "cursor-pointer hover:bg-orange-100",
                    )}
                  >
                    {isPreparingPhotos ? <LoadingSpinner /> : <Upload className="h-4 w-4" />}
                    <span className="break-words">
                      {isPreparingPhotos
                        ? "Adding photos…"
                        : attachments.length === 0
                          ? "Take or upload photos"
                          : attachments.length >= MEDICAL_REP_MAX_PHOTOS
                            ? `${countLabel(attachments.length, "photo", "photos")} added`
                            : `${countLabel(attachments.length, "photo", "photos")} added — add more`}
                    </span>
                    <input
                      key={fileInputKey}
                      accept="image/*"
                      className="hidden"
                      disabled={isPreparingPhotos || attachments.length >= MEDICAL_REP_MAX_PHOTOS}
                      multiple
                      onChange={(event) => void addPhotos(event.target.files)}
                      type="file"
                    />
                  </label>
                  {attachments.length > 0 ? (
                    <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {attachments.map((photo, index) => (
                        <li className={`grid gap-1 border border-slate-200 bg-white p-1 ${adminSoftDepthClassName}`} key={photo.key}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview, never a remote image */}
                          <img
                            alt={`Photo ${index + 1}`}
                            className="aspect-square w-full object-cover"
                            src={photo.previewUrl}
                          />
                          <button
                            className="min-h-8 text-xs font-bold text-orange-700 hover:underline"
                            onClick={() => removePhoto(photo.key)}
                            type="button"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {pickRefusal ? (
                    <p className="mt-2 break-words text-sm font-semibold text-rose-700" role="alert">
                      {pickRefusal}
                    </p>
                  ) : null}
                  <p
                    className={cn(
                      "mt-2 text-sm font-semibold",
                      photoProblem ? "text-amber-800" : attachments.length === 0 ? "text-slate-600" : "text-emerald-700",
                    )}
                  >
                    {photoProblem ??
                      (attachments.length === 0
                        ? "With No ticket you can submit without photos."
                        : `${countLabel(attachments.length, "photo", "photos")} ready. You can add up to ${MEDICAL_REP_MAX_PHOTOS}.`)}
                  </p>
                </FormField>
              </div>

              <div className="md:col-span-3">
                <FormField label="From Date">
                  <Input
                    onChange={(event) => setTripStartDate(event.target.value)}
                    required
                    type="date"
                    value={tripStartDate}
                  />
                </FormField>
              </div>

              <div className="md:col-span-3">
                <FormField label="To Date">
                  <Input
                    min={tripStartDate || undefined}
                    onChange={(event) => setTripEndDate(event.target.value)}
                    required
                    type="date"
                    value={tripEndDate}
                  />
                </FormField>
              </div>

              {/* Ticket or No ticket (owner, 2026-12-15). No ticket takes the two amounts away: the
                  fixed train fare under “To” replaces them, exactly as on a district manager's trip. */}
              <div className="md:col-span-6">
                <FormField label="Ticket">
                  <PortalSegmentedTabs className="grid min-h-12 grid-cols-2">
                    <button
                      aria-pressed={!noTicket}
                      className={tabButtonClassName(!noTicket)}
                      onClick={() => chooseTicketMode(false)}
                      type="button"
                    >
                      <ReceiptText className="h-4 w-4 shrink-0" />
                      Ticket
                    </button>
                    <button
                      aria-pressed={noTicket}
                      className={tabButtonClassName(noTicket)}
                      onClick={() => chooseTicketMode(true)}
                      type="button"
                    >
                      <TrainFront className="h-4 w-4 shrink-0" />
                      No ticket
                    </button>
                  </PortalSegmentedTabs>
                </FormField>
              </div>

              {noTicket ? null : (
                <>
              <div className="md:col-span-3">
                <FormField label="Go Ticket Amount">
                  <Input
                    min="0"
                    onChange={(event) => setGoTicketAmount(event.target.value)}
                    placeholder="EGP"
                    required
                    type="number"
                    value={goTicketAmount}
                  />
                </FormField>
              </div>

              <div className="md:col-span-3">
                <FormField label="Return Ticket Amount">
                  <Input
                    min="0"
                    onChange={(event) => setReturnTicketAmount(event.target.value)}
                    placeholder="EGP"
                    required
                    type="number"
                    value={returnTicketAmount}
                  />
                </FormField>
              </div>
                </>
              )}

              <div className="md:col-span-6">
                <FormField label="To">
                  {/* Was a free-text box. The one submission ever made through this path stored
                      "Baniseaf" as the trip's destination — a misspelling of Beni Suef that no
                      report could group, match or map. Picking from real Egyptian places costs the
                      rep FEWER keystrokes, not more, which is the only version of this change
                      worth making to his screen. */}
                  <PlacesAutocompleteInput
                    endpoint={EXPENSE_PLACES_ENDPOINT}
                    onSelect={(prediction) => {
                      setToLocation(prediction.description);
                      setToPlaceId(prediction.placeId);
                      if (noTicket) void loadFare(prediction.placeId);
                    }}
                    placeholder="Search destination"
                    value={toLocation}
                  />
                </FormField>
              </div>

              {noTicket ? (
                <div className="md:col-span-6">
                  <FormField label="Train fare (fixed)">
                    <NoTicketFarePanel
                      destination={toLocation}
                      onRetry={() => void loadFare(toPlaceId)}
                      quote={fareQuote}
                    />
                  </FormField>
                </div>
              ) : null}

              <div className="md:col-span-6">
                <FormField label="Note">
                  <textarea
                    className={cn(phxTextareaClassName, "min-h-40")}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Reason for this expense"
                    required
                    value={notes}
                  />
                </FormField>
              </div>

              {/* AM · PM · Pharmacies, three figures apart (the golden rule) — a third of the row each.
                  The placeholder is short because a third of the row is ~185px at 1024px with the
                  sidebar open; where the figures come from is the sentence under the three. */}
              <div className="md:col-span-2">
                <FormField label="AM Visits">
                  <Input
                    disabled
                    placeholder="Filled automatically"
                    readOnly
                    value={amWorkload}
                  />
                </FormField>
              </div>

              <div className="md:col-span-2">
                <FormField label="PM Visits">
                  <Input
                    disabled
                    placeholder="Filled automatically"
                    readOnly
                    value={pmWorkload}
                  />
                </FormField>
              </div>

              <div className="md:col-span-2">
                <FormField label="Pharmacy Visits">
                  <Input
                    disabled
                    placeholder="Filled automatically"
                    readOnly
                    value=""
                  />
                </FormField>
              </div>

              <div className="md:col-span-6">
                <p className="text-xs font-semibold text-slate-500">
                  Workload is resolved automatically from the official published Double Visit Analytics snapshot after submission,
                  as three figures: AM, PM and Pharmacies.
                </p>
              </div>

              {!canSubmit ? (
                <div className="md:col-span-6">
                  <div className="rounded-none border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
                    Residence must be configured before this request can be submitted.
                  </div>
                </div>
              ) : null}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 bg-slate-50 px-4 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3 text-base font-black text-slate-800">
                <CalendarDays className="h-5 w-5 shrink-0 text-orange-500" />
                <span>Total: {egp(formTotal)}</span>
              </div>
              {missing.length > 0 && !isSubmitting ? (
                <p
                  className="w-full text-sm font-semibold text-amber-800 sm:w-auto sm:min-w-0 sm:flex-1 sm:text-right"
                  id="medical-rep-expense-missing"
                >
                  Still missing: {missing.join(" · ")}
                </p>
              ) : null}
              <button
                aria-describedby={missing.length > 0 && !isSubmitting ? "medical-rep-expense-missing" : undefined}
                className={cn(phxButtonAccentClassName, "w-full sm:w-auto sm:min-w-[220px]")}
                disabled={!canSend}
                type="submit"
              >
                {isSubmitting ? <LoadingSpinner className="text-white" /> : <Send className="h-4 w-4" />}
                Submit Expense
              </button>
            </div>
          </form>
        </PortalSection>
      ) : (
        <PortalSection
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral">{countLabel(filteredRequests.length, "claim", "claims")}</Badge>
              <Badge variant="neutral">{egp(filteredTotal)}</Badge>
              <button
                className={phxButtonGhostClassName}
                onClick={() => void downloadExpenseWorkbook(filteredRequests, employeeName)}
                type="button"
              >
                <Download className="h-4 w-4" />
                Download Excel
              </button>
            </div>
          }
          eyebrow="History"
          title="Your submitted claims"
        >
          <div className="border-b border-slate-100 p-4 sm:p-6">
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px_220px]">
              <label className="relative block min-w-0">
                <span className="sr-only">Search claims</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  className="pl-9"
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Request, destination or note"
                  value={query}
                />
              </label>

              <label className="relative block min-w-0">
                <span className="sr-only">Status filter</span>
                <ListFilter className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <SearchableSelect
                  className="w-full appearance-none px-9"
                  onChange={(event) => setStatusFilter(event.target.value as ExpenseStatusFilter)}
                  value={statusFilter}
                >
                  <option value="all">All statuses</option>
                  <option value="submitted">Submitted</option>
                  <option value="approved">Approved</option>
                  <option value="declined">Declined</option>
                </SearchableSelect>
              </label>

              <label className="relative block min-w-0">
                <span className="sr-only">Order claims</span>
                <ArrowUpDown className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <SearchableSelect
                  className="w-full appearance-none px-9"
                  onChange={(event) => setOrderBy(event.target.value as ExpenseOrder)}
                  value={orderBy}
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="highest_total">Highest total</option>
                  <option value="lowest_total">Lowest total</option>
                  <option value="destination">Destination A-Z</option>
                </SearchableSelect>
              </label>
            </div>
          </div>

          {filteredRequests.length === 0 ? (
            requests.length === 0 ? (
              <PortalEmptyState
                message="Claims you send from the Submit Expense tab will show here."
                title="No claims yet"
              />
            ) : (
              <PortalEmptyState
                message="Nothing matches these filters. Clear the search or choose another status."
                title="No matching claims"
              />
            )
          ) : (
            <>
              {/* Desktop and tablet: a fixed five-column table that divides the card's width, so no
                  address, destination or note can push it sideways — they wrap inside their column.
                  Merged, never shrunk: dates with the route, and Go / Return / Total stacked in one
                  cell. No employee column: every claim here is the viewer's own. */}
              <div className="hidden md:block">
                <table className="w-full table-fixed border-collapse text-left text-sm">
                  <colgroup>
                    <col className="w-[19%]" />
                    <col className="w-[28%]" />
                    <col className="w-[19%]" />
                    <col className="w-[10%]" />
                    <col className="w-[24%]" />
                  </colgroup>
                  <thead className="bg-slate-900 text-xs font-black uppercase tracking-[0.14em] text-white">
                    <tr>
                      <th className="px-3 py-3">Request</th>
                      <th className="px-3 py-3">Trip</th>
                      <th className="px-3 py-3">Tickets</th>
                      <th className="px-3 py-3">Files</th>
                      <th className="px-3 py-3">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-orange-100 bg-white">
                    {filteredRequests.map((request) => (
                      <tr className="align-top transition hover:bg-orange-50/40" key={getRequestKey(request)}>
                        <td className="px-3 py-3">
                          <p className="break-words font-mono text-xs font-bold text-slate-600">MR-{request.id}</p>
                          <Badge className="mt-1.5" variant={statusVariant(request.status)}>
                            {normalizeStatus(request.status)}
                          </Badge>
                        </td>
                        <td className="px-3 py-3">
                          <p className="break-words font-semibold text-slate-900">{tripDatesLabel(request)}</p>
                          {isOtherRequest(request) ? (
                            <p className="mt-1 break-words font-semibold text-slate-900">Other expense · no travel</p>
                          ) : (
                          <p className="mt-1 break-words font-medium text-slate-700">
                            <span dir="auto">{requestFromLabel(request)}</span>
                            <span aria-hidden="true" className="px-1 text-orange-500">→</span>
                            <span className="sr-only"> to </span>
                            <span className="font-semibold text-slate-900" dir="auto">
                              {request.toLabel || "—"}
                            </span>
                          </p>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          {isOtherRequest(request) ? (
                            <dl className="space-y-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                                <dt className="text-xs font-bold text-slate-600">Invoice amount</dt>
                                <dd className="min-w-0 break-words font-black tabular-nums text-slate-950">
                                  {egp(requestTotal(request))}
                                </dd>
                              </div>
                            </dl>
                          ) : (
                          <dl className="space-y-1">
                            {isNoTicketRequest(request) ? (
                              <div>
                                <dt className="text-xs font-bold text-slate-600">No ticket · train fare</dt>
                                {request.noTicketFare ? (
                                  <dd className="break-words text-xs font-medium text-slate-600">
                                    {request.noTicketFare.fromStation} → {request.noTicketFare.toStation}
                                  </dd>
                                ) : null}
                              </div>
                            ) : null}
                            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                              <dt className="text-xs font-semibold text-slate-500">Go</dt>
                              <dd className="min-w-0 break-words font-semibold tabular-nums text-slate-800">
                                {egp(request.goTicketAmount)}
                              </dd>
                            </div>
                            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                              <dt className="text-xs font-semibold text-slate-500">Return</dt>
                              <dd className="min-w-0 break-words font-semibold tabular-nums text-slate-800">
                                {egp(request.returnTicketAmount)}
                              </dd>
                            </div>
                            <div className="flex flex-wrap items-baseline justify-between gap-x-2 border-t border-slate-100 pt-1">
                              <dt className="text-xs font-bold text-slate-600">Total</dt>
                              <dd className="min-w-0 break-words font-black tabular-nums text-slate-950">
                                {egp(requestTotal(request))}
                              </dd>
                            </div>
                          </dl>
                          )}
                        </td>
                        <td className="px-3 py-3 font-semibold tabular-nums text-slate-700">
                          {request.attachmentCount}
                        </td>
                        <td className="break-words px-3 py-3 font-medium text-slate-700" dir="auto">
                          {request.notes || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 p-4 md:hidden">
                {filteredRequests.map((request) => (
                  <div
                    className="rounded-none border border-slate-200 bg-white p-4 shadow-[0_12px_28px_rgba(15,23,42,0.06)]"
                    key={`${getRequestKey(request)}-mobile`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-bold text-slate-500">MR-{request.id}</p>
                        <p className="mt-1 break-words font-black text-slate-950" dir="auto">
                          {isOtherRequest(request) ? "Other expense · no travel" : request.toLabel}
                        </p>
                      </div>
                      <Badge className="shrink-0" variant={statusVariant(request.status)}>
                        {normalizeStatus(request.status)}
                      </Badge>
                    </div>
                    <p className="mt-2 text-sm font-medium text-slate-600">{tripDatesLabel(request)}</p>
                    {isOtherRequest(request) ? (
                    <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                      <p className="text-slate-600">
                        Invoice amount: <span className="font-bold text-slate-950">{egp(requestTotal(request))}</span>
                      </p>
                      <p className="text-slate-600">
                        Files: <span className="font-bold text-slate-950">{request.attachmentCount}</span>
                      </p>
                    </div>
                    ) : (
                    <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                      {isNoTicketRequest(request) ? (
                        <p className="col-span-2 break-words font-semibold text-slate-700">
                          No ticket · train fare
                          {request.noTicketFare
                            ? ` ${request.noTicketFare.fromStation} → ${request.noTicketFare.toStation}`
                            : ""}
                        </p>
                      ) : null}
                      <p className="text-slate-600">
                        Go: <span className="font-bold text-slate-950">{egp(request.goTicketAmount)}</span>
                      </p>
                      <p className="text-slate-600">
                        Return:{" "}
                        <span className="font-bold text-slate-950">{egp(request.returnTicketAmount)}</span>
                      </p>
                      <p className="text-slate-600">
                        Total:{" "}
                        <span className="font-bold text-slate-950">
                          {egp(requestTotal(request))}
                        </span>
                      </p>
                      <p className="text-slate-600">
                        Files: <span className="font-bold text-slate-950">{request.attachmentCount}</span>
                      </p>
                    </div>
                    )}
                    {request.notes ? (
                      <p className="mt-3 break-words text-sm font-medium text-slate-700" dir="auto">
                        {request.notes}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </>
          )}
        </PortalSection>
      )}
    </div>
  );
}
