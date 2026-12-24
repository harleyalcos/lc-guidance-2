import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { invoke } from "@tauri-apps/api/core";

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
/** Blank edge kept where a long page is split; printers cannot print to the paper's edge. */
const SPLIT_MARGIN_MM = 15;
/** Pages slightly longer than A4 are shrunk to fit down to this size, then split. */
const SMALLEST_FIT = 0.8;

/**
 * Where to cut a page that is too long: the nearest blank row above the limit, so a line
 * of text is never sliced in half.
 */
function findBlankRow(canvas: HTMLCanvasElement, top: number, limit: number): number {
  if (limit >= canvas.height) return canvas.height;
  const searchHeight = Math.min(300, limit - top - 1);
  const context = canvas.getContext("2d");
  if (!context || searchHeight < 1) return limit;
  const pixels = context.getImageData(0, limit - searchHeight, canvas.width, searchHeight).data;
  const rowLength = canvas.width * 4;
  for (let row = searchHeight - 1; row >= 0; row -= 1) {
    const start = row * rowLength;
    let blank = true;
    for (let index = start; index < start + rowLength && blank; index += 4) {
      blank = pixels[index] > 250 && pixels[index + 1] > 250 && pixels[index + 2] > 250;
    }
    if (blank) return limit - searchHeight + row + 1;
  }
  return limit;
}

function slice(canvas: HTMLCanvasElement, top: number, bottom: number): HTMLCanvasElement {
  const part = document.createElement("canvas");
  part.width = canvas.width;
  part.height = bottom - top;
  part.getContext("2d")?.drawImage(canvas, 0, -top);
  return part;
}

/**
 * Save each child of `root` as one A4 page in the Downloads folder. Pages are captured one
 * at a time: one tall picture of everything adds a blank page at the end and exceeds the
 * browser's picture size limit when a case has many photos.
 */
export async function exportPagesToPdf(root: HTMLElement, filename: string): Promise<void> {
  await document.fonts.ready;
  await Promise.all(Array.from(root.querySelectorAll("img"), (image) => image.decode().catch(() => undefined)));

  root.dataset.pdfRoot = "true";
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  let isFirst = true;
  const addPage = (canvas: HTMLCanvasElement, width = A4_WIDTH_MM, top = 0) => {
    if (!isFirst) pdf.addPage();
    isFirst = false;
    const height = Math.min(A4_HEIGHT_MM, (canvas.height / canvas.width) * width);
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", (A4_WIDTH_MM - width) / 2, top, width, height);
  };

  for (const page of Array.from(root.children) as HTMLElement[]) {
    const canvas = await html2canvas(page, {
      scale: 2,
      useCORS: true,
      logging: false,
      backgroundColor: "#ffffff",
      scrollX: 0,
      scrollY: 0,
      onclone: (copy) => {
        copy.documentElement.classList.remove("dark");
        // The real page count is only known at the end, so page numbers are added below.
        copy.querySelectorAll<HTMLElement>("[data-page-number]").forEach((element) => { element.style.visibility = "hidden"; });
        const target = copy.querySelector<HTMLElement>("[data-pdf-root]");
        if (target) {
          Object.assign(target.style, {
            position: "absolute", left: "0", top: "0", width: "210mm", opacity: "1", visibility: "visible", overflow: "visible",
          });
        }
      },
    });
    const pageHeight = Math.round((canvas.width * A4_HEIGHT_MM) / A4_WIDTH_MM);
    const fit = pageHeight / canvas.height;
    if (fit >= SMALLEST_FIT) {
      addPage(canvas, A4_WIDTH_MM * Math.min(1, fit));
      continue;
    }
    const margin = Math.round((canvas.width * SPLIT_MARGIN_MM) / A4_WIDTH_MM);
    for (let top = 0; top < canvas.height; ) {
      // The first part starts with the letterhead, which already has its own top margin.
      const topMargin = top === 0 ? 0 : margin;
      const bottom = findBlankRow(canvas, top, top + pageHeight - topMargin - margin);
      addPage(slice(canvas, top, bottom), A4_WIDTH_MM, topMargin === 0 ? 0 : SPLIT_MARGIN_MM);
      top = bottom;
    }
  }

  const pageCount = pdf.getNumberOfPages();
  pdf.setFont("helvetica", "bold").setFontSize(7);
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.text(`Page ${page} of ${pageCount}`, A4_WIDTH_MM - 12.7, A4_HEIGHT_MM - 9.5, { align: "right" });
  }

  const base64Data = pdf.output("datauristring").split(",")[1];
  await invoke("save_pdf", { base64Data, filename });
}
