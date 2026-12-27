import { CourseRecords } from "@/components/training-courses/course-records";
import { FormError } from "@/components/ui/form-kit";
import { logError } from "@/lib/observability/log";
import { loadCourseRecords, type CourseRecord } from "@/lib/training-courses/service";

/** The training record on a page that has other things on it: a failed read says so and leaves the rest of the page alone. */
export async function CourseRecordsSection() {
  let records: CourseRecord[] | null = null;
  try {
    records = await loadCourseRecords();
  } catch (error) {
    logError("The training records could not be read", { error, labels: { event: "training_records_failed" } });
  }
  return records ? <CourseRecords records={records} /> : <FormError>The training record could not be read. Reload the page in a minute.</FormError>;
}
