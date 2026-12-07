import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from "react";
import {
  ArrowUpRight,
  Circle,
  Download,
  Eraser,
  FileDown,
  Files,
  FileUp,
  Highlighter,
  ImagePlus,
  Minus,
  Pause,
  Pen,
  Play,
  Plus,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Redo2,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  WHITEBOARD_COLORS,
  WHITEBOARD_COLOR_LABELS,
  canModerateRole,
  type ClassroomRole,
  type WhiteboardBoardPage,
  type WhiteboardElement,
  type WhiteboardElementInput,
  type WhiteboardPage,
  type WhiteboardPoint,
} from "../../call/protocol.ts";
import { type BoardFileAttachment } from "../../call/boardFiles.ts";
import {
  MARKER_DEFAULT_WIDTH,
  STICKY_COLORS,
  STICKY_COLOR_LABELS,
  TEXT_SIZE_CHOICES,
  clampTextSize,
  fitImageIntoBoard,
} from "../../call/boardGeometry.ts";
import {
  buildArrowInput,
  buildImageInput,
  buildLineInput,
  buildShapeInput,
  buildStickyInput,
  buildStrokeInput,
  buildTextInput,
  validateWhiteboardElementInput,
} from "../../call/whiteboard.ts";
import {
  PDF_IMPORT_MAX_PAGES,
  getPdfPageCount,
  pdfPageCacheKey,
  renderPdfPageToCanvas,
} from "../../call/pdfRender.ts";
import {
  canvasToPngBlob,
  downloadBlob,
  whiteboardAllPagesFileName,
  whiteboardExportFileName,
} from "../../call/boardExport.ts";
import { buildPageListRows } from "../../call/whiteboardPages.ts";
import {
  drawErasePreview,
  drawLineGeometry,
  drawShapeGeometry,
  drawStrokePath,
  drawWhiteboardPage,
} from "./boardRender.ts";

/** Internal canvas resolution; elements are stored in normalised 0-1
 *  coordinates, so this only sets the drawing surface, not the data. */
const CANVAS_WIDTH = 960;
const CANVAS_HEIGHT = 540;

const WIDTH_CHOICES = [
  { label: "Thin", width: 3 },
  { label: "Medium", width: 7 },
  { label: "Thick", width: 14 },
];

type WhiteboardTool =
  | "pen"
  | "marker"
  | "eraser"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "text"
  | "sticky";

const TOOLS: Array<{ id: WhiteboardTool; label: string; Icon: LucideIcon }> = [
  { id: "pen", label: "Pen", Icon: Pen },
  { id: "marker", label: "Marker", Icon: Highlighter },
  { id: "eraser", label: "Eraser", Icon: Eraser },
  { id: "rect", label: "Rectangle", Icon: Square },
  { id: "ellipse", label: "Ellipse", Icon: Circle },
  { id: "line", label: "Line", Icon: Minus },
  { id: "arrow", label: "Arrow", Icon: ArrowUpRight },
  { id: "text", label: "Text", Icon: Type },
  { id: "sticky", label: "Sticky note", Icon: StickyNote },
];

/** Text is capped at 500 chars, sticky notes at 200 (server rules). */
const TEXT_MAX_LENGTH = 500;
const STICKY_MAX_LENGTH = 200;

interface DragState {
  kind: WhiteboardTool;
  start: WhiteboardPoint;
  current: WhiteboardPoint;
  points: WhiteboardPoint[];
}

interface TextDraft {
  x: number;
  y: number;
  kind: "text" | "sticky";
}

export interface WhiteboardProps {
  /** Elements on the current page only, in z-order. */
  elements: WhiteboardElement[];
  pages: WhiteboardPage[];
  currentPageId: string | null;
  /** Whether students may draw (moderators are never blocked). */
  drawingEnabled: boolean;
  myRole: ClassroomRole;
  onClose: () => void;
  /** Moderator-only: clears the current page for everyone. */
  onClear: () => void;
  onSendElement: (pageId: string, element: WhiteboardElementInput) => Promise<string>;
  onErase: (pageId: string, points: WhiteboardPoint[]) => Promise<string[]>;
  onUndo: () => Promise<string | undefined>;
  onRedo: () => Promise<string | undefined>;
  /** Moderator-only: adds a blank page. */
  onAddPage: () => Promise<WhiteboardPage | undefined>;
  /** Moderator-only: switches the whole room to another page. */
  onSwitchPage: (pageId: string) => Promise<void>;
  /** Moderator-only: deletes a page for everyone (the server
   *  refuses the last page). */
  onDeletePage: (pageId: string) => Promise<void>;
  /** Snapshot of every page, in order, for whole-board export. */
  onGetBoard: () => Promise<WhiteboardBoardPage[]>;
  /** Moderator-only: imports an uploaded PDF, one board page per PDF page. */
  onAddPdf: (url: string, pageCount: number) => Promise<void>;
  /** Moderator-only: flips whether students may draw. */
  onSetDrawing: (enabled: boolean) => Promise<void>;
  onUploadFile: (file: File) => Promise<BoardFileAttachment>;
  /** A board-file URL the browser can fetch: the download route
   *  needs roomId+socketId proof, which this appends. */
  fileHref: (url: string) => string;
}

const Whiteboard = ({
  elements,
  pages,
  currentPageId,
  drawingEnabled,
  myRole,
  onClose,
  onClear,
  onSendElement,
  onErase,
  onUndo,
  onRedo,
  onAddPage,
  onSwitchPage,
  onDeletePage,
  onGetBoard,
  onAddPdf,
  onSetDrawing,
  onUploadFile,
  fileHref,
}: WhiteboardProps) => {
  const isModerator = canModerateRole(myRole);
  const canDraw = isModerator || drawingEnabled;
  const currentPage = pages.find((page) => page.id === currentPageId) ?? null;
  const currentPageIndex = pages.findIndex((page) => page.id === currentPageId);
  // The sidebar rows: switch/delete rules decided in one pure place.
  const pageRows = buildPageListRows(pages, currentPageId, isModerator);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef<DragState | null>(null);
  const drawingRef = useRef(false);
  const imageCacheRef = useRef(new Map<string, HTMLImageElement>());
  const pdfCacheRef = useRef(new Map<string, HTMLCanvasElement>());
  const pdfLoadingRef = useRef(new Set<string>());
  const pdfFailedRef = useRef(new Set<string>());
  // The overlay textarea fires both Enter-commit and blur-commit; the
  // flag stops the second one from sending the element twice.
  const draftCommittedRef = useRef(false);
  const draftTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  // When the draft opened: a blur in the first moments after opening
  // is the click that placed it, not the user leaving (see the
  // preventDefault in handlePointerDown).
  const draftOpenedAtRef = useRef(0);

  const [tool, setTool] = useState<WhiteboardTool>("pen");
  const [color, setColor] = useState<string>(WHITEBOARD_COLORS[0]);
  const [width, setWidth] = useState<number>(3);
  const [textSize, setTextSize] = useState<number>(TEXT_SIZE_CHOICES[1]);
  const [stickyColor, setStickyColor] = useState<string>(STICKY_COLORS[0]);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [draftText, setDraftText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [exporting, setExporting] = useState(false);
  // The page-list sidebar is local UI state only: which page is
  // current is server state, but whether the list is open is not.
  const [pagesOpen, setPagesOpen] = useState(false);
  // The page awaiting delete confirmation in the in-app popup;
  // null when no delete is being confirmed.
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  // Colour and width are read inside pointer handlers and async asset
  // callbacks, which close over the render they were attached in —
  // keep the live values in refs.
  const colorRef = useRef(color);
  const widthRef = useRef(width);
  colorRef.current = color;
  widthRef.current = width;
  // Redraws also run from async callbacks (image/PDF loads) that may
  // outlive their render — read the latest elements through a ref so a
  // late load never repaints a page the room has already left.
  const elementsRef = useRef(elements);
  elementsRef.current = elements;

  const reportError = (err: unknown) => {
    setError(err instanceof Error ? err.message : "something went wrong");
  };

  const drawDraft = (ctx: CanvasRenderingContext2D) => {
    const drag = draftRef.current;
    if (!drag) return;
    if (drag.kind === "pen" || drag.kind === "marker") {
      drawStrokePath(
        ctx,
        drag.points,
        colorRef.current,
        widthRef.current,
        drag.kind,
        CANVAS_WIDTH,
        CANVAS_HEIGHT,
      );
    } else if (drag.kind === "eraser") {
      drawErasePreview(ctx, drag.points, CANVAS_WIDTH, CANVAS_HEIGHT);
    } else if (drag.kind === "rect" || drag.kind === "ellipse") {
      drawShapeGeometry(
        ctx,
        drag.kind,
        drag.start.x,
        drag.start.y,
        drag.current.x - drag.start.x,
        drag.current.y - drag.start.y,
        colorRef.current,
        widthRef.current,
        CANVAS_WIDTH,
        CANVAS_HEIGHT,
      );
    } else if (drag.kind === "line" || drag.kind === "arrow") {
      drawLineGeometry(
        ctx,
        drag.start.x,
        drag.start.y,
        drag.current.x,
        drag.current.y,
        colorRef.current,
        widthRef.current,
        drag.kind === "arrow",
        CANVAS_WIDTH,
        CANVAS_HEIGHT,
      );
    }
  };

  const redraw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawWhiteboardPage(
      ctx,
      elementsRef.current,
      { images: imageCacheRef.current, pdfPages: pdfCacheRef.current },
      CANVAS_WIDTH,
      CANVAS_HEIGHT,
    );
    // The stroke/shape still being drawn: show it immediately, before
    // the server echo comes back.
    drawDraft(ctx);
  };

  // Load the assets this page needs (images by URL, PDF backgrounds by
  // page) and redraw when each one lands. Runs every render, guarded
  // by the caches so no asset loads twice.
  useEffect(() => {
    for (const element of elements) {
      if (element.type === "image") {
        if (!imageCacheRef.current.has(element.url)) {
          const img = new Image();
          // Anonymous cross-origin load, set before src (after src it
          // has no effect): without it the image taints every canvas
          // it is drawn to and the export (toBlob / toDataURL) refuses.
          img.crossOrigin = "anonymous";
          imageCacheRef.current.set(element.url, img);
          img.onload = () => redraw();
          img.onerror = () => {
            imageCacheRef.current.delete(element.url);
          };
          img.src = fileHref(element.url);
        }
      } else if (element.type === "pdf") {
        const key = pdfPageCacheKey(element.url, element.page);
        if (
          !pdfCacheRef.current.has(key) &&
          !pdfLoadingRef.current.has(key) &&
          !pdfFailedRef.current.has(key)
        ) {
          pdfLoadingRef.current.add(key);
          void renderPdfPageToCanvas(
            fileHref(element.url),
            element.page,
            CANVAS_WIDTH,
            CANVAS_HEIGHT,
          )
            .then((pageCanvas) => {
              pdfCacheRef.current.set(key, pageCanvas);
              pdfLoadingRef.current.delete(key);
              redraw();
            })
            .catch(() => {
              pdfLoadingRef.current.delete(key);
              pdfFailedRef.current.add(key);
            });
        }
      }
    }
    redraw();
  });

  const pointFromEvent = (e: PointerEvent<HTMLCanvasElement>): WhiteboardPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    return {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
    };
  };

  const sendElement = (pageId: string, input: WhiteboardElementInput) => {
    const problem = validateWhiteboardElementInput(input);
    if (problem) {
      setError(problem);
      return;
    }
    onSendElement(pageId, input).catch(reportError);
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw || currentPageId === null || textDraft !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setError(null);
    const point = pointFromEvent(e);
    if (tool === "text" || tool === "sticky") {
      // The click that opens the draft must not steal the textarea's
      // focus: preventing the pointerdown default suppresses the
      // compatibility mousedown, whose default action would blur the
      // just-focused textarea (the canvas is not focusable) and the
      // blur handler would commit an empty draft at once.
      e.preventDefault();
      draftCommittedRef.current = false;
      draftOpenedAtRef.current = Date.now();
      setDraftText("");
      setTextDraft({ x: point.x, y: point.y, kind: tool });
      return;
    }
    drawingRef.current = true;
    draftRef.current = { kind: tool, start: point, current: point, points: [point] };
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const drag = draftRef.current;
    if (!drag) return;
    const point = pointFromEvent(e);
    if (drag.kind === "pen" || drag.kind === "marker" || drag.kind === "eraser") {
      drag.points = [...drag.points, point];
    }
    drag.current = point;
    redraw();
  };

  const finishDrag = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const drag = draftRef.current;
    draftRef.current = null;
    if (!drag || currentPageId === null) {
      redraw();
      return;
    }
    const pageId = currentPageId;
    if (drag.kind === "pen" || drag.kind === "marker") {
      // One completed stroke per pointer-up, sent as a whole — never
      // per point. A tap with no movement has fewer than 2 points and
      // draws nothing.
      if (drag.points.length >= 2) {
        sendElement(
          pageId,
          buildStrokeInput(drag.points, colorRef.current, widthRef.current, drag.kind),
        );
      }
    } else if (drag.kind === "eraser") {
      // Whole elements only; the server decides what the path touches.
      if (drag.points.length >= 2) {
        onErase(pageId, drag.points).catch(reportError);
      }
    } else if (drag.kind === "rect" || drag.kind === "ellipse") {
      const w = drag.current.x - drag.start.x;
      const h = drag.current.y - drag.start.y;
      if (Math.abs(w) >= 0.005 || Math.abs(h) >= 0.005) {
        sendElement(
          pageId,
          buildShapeInput(drag.kind, drag.start.x, drag.start.y, w, h, colorRef.current, widthRef.current),
        );
      }
    } else if (drag.kind === "line" || drag.kind === "arrow") {
      const dx = drag.current.x - drag.start.x;
      const dy = drag.current.y - drag.start.y;
      if (Math.hypot(dx, dy) >= 0.005) {
        sendElement(
          pageId,
          drag.kind === "line"
            ? buildLineInput(drag.start.x, drag.start.y, drag.current.x, drag.current.y, colorRef.current, widthRef.current)
            : buildArrowInput(drag.start.x, drag.start.y, drag.current.x, drag.current.y, colorRef.current, widthRef.current),
        );
      }
    }
    redraw();
  };

  const commitTextDraft = () => {
    if (draftCommittedRef.current) return;
    draftCommittedRef.current = true;
    const draft = textDraft;
    const text = draftText.trim();
    setTextDraft(null);
    setDraftText("");
    if (!draft || currentPageId === null || text === "") return;
    if (draft.kind === "text") {
      sendElement(
        currentPageId,
        buildTextInput(draft.x, draft.y, text.slice(0, TEXT_MAX_LENGTH), colorRef.current, clampTextSize(textSize)),
      );
    } else {
      sendElement(
        currentPageId,
        buildStickyInput(draft.x, draft.y, text.slice(0, STICKY_MAX_LENGTH), stickyColor),
      );
    }
  };

  const cancelTextDraft = () => {
    draftCommittedRef.current = true;
    setTextDraft(null);
    setDraftText("");
  };

  const selectTool = (next: WhiteboardTool) => {
    setTool(next);
    setError(null);
    if (next === "marker") setWidth(MARKER_DEFAULT_WIDTH);
  };

  const loadImageSize = (href: string): Promise<{ width: number; height: number }> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      // Same anonymous load as the board images: keeps the sizing load
      // and the board load in one CORS mode, so the browser can share
      // the cached response instead of fetching the file twice.
      img.crossOrigin = "anonymous";
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error("could not read that image"));
      img.src = href;
    });
  };

  const handleImageFile = async (file: File) => {
    if (currentPageId === null) return;
    setUploading(true);
    setError(null);
    try {
      const attachment = await onUploadFile(file);
      const size = await loadImageSize(fileHref(attachment.url));
      const rect = fitImageIntoBoard(size.width, size.height);
      if (!rect) throw new Error("could not read that image");
      await onSendElement(
        currentPageId,
        buildImageInput(rect.x, rect.y, rect.w, rect.h, attachment.url, attachment.name),
      );
    } catch (err) {
      reportError(err);
    } finally {
      setUploading(false);
    }
  };

  const handlePdfFile = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const attachment = await onUploadFile(file);
      const pageCount = await getPdfPageCount(fileHref(attachment.url));
      if (pageCount > PDF_IMPORT_MAX_PAGES) {
        setError("that PDF has more than " + PDF_IMPORT_MAX_PAGES + " pages");
        return;
      }
      await onAddPdf(attachment.url, pageCount);
    } catch (err) {
      reportError(err);
    } finally {
      setUploading(false);
    }
  };

  const onImageInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void handleImageFile(file);
  };

  const onPdfInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void handlePdfFile(file);
  };

  /** The current page rendered offscreen; the export source of truth. */
  const renderOffscreen = (scale: number): HTMLCanvasElement | null => {
    const canvas = document.createElement("canvas");
    canvas.width = CANVAS_WIDTH * scale;
    canvas.height = CANVAS_HEIGHT * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    drawWhiteboardPage(
      ctx,
      elements,
      { images: imageCacheRef.current, pdfPages: pdfCacheRef.current },
      canvas.width,
      canvas.height,
    );
    return canvas;
  };

  const exportFileName = (ext: "png" | "pdf"): string => {
    return whiteboardExportFileName(currentPage?.name ?? "", currentPageIndex, ext);
  };

  const exportPng = async () => {
    const canvas = renderOffscreen(2);
    if (!canvas) {
      setError("could not render the board for export");
      return;
    }
    setExporting(true);
    try {
      const blob = await canvasToPngBlob(canvas);
      downloadBlob(blob, exportFileName("png"));
    } catch (err) {
      reportError(err);
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async () => {
    const canvas = renderOffscreen(1);
    if (!canvas) {
      setError("could not render the board for export");
      return;
    }
    setExporting(true);
    try {
      // jsPDF loads on demand so the export library stays out of the
      // call's initial bundle.
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({
        orientation: "landscape",
        unit: "px",
        format: [CANVAS_WIDTH, CANVAS_HEIGHT],
      });
      doc.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      doc.save(exportFileName("pdf"));
    } catch (err) {
      reportError(err);
    } finally {
      setExporting(false);
    }
  };

  /** Delete the page named in the confirm popup, for everyone.
   *  The server's post-delete broadcasts move the room to the
   *  first remaining page when needed. */
  const confirmDeletePage = () => {
    if (deleteTarget === null) return;
    const pageId = deleteTarget.id;
    setDeleteTarget(null);
    onDeletePage(pageId).catch(reportError);
  };

  /** One board image, loaded for export; rejects with the page name
   *  so a failed load names the page it belongs to. */
  const loadBoardImage = (href: string, pageName: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      // Anonymous cross-origin load: this image is drawn straight onto
      // the export canvas, so a tainted load would fail the whole export.
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error("could not load an image on " + pageName + " for export"));
      img.src = href;
    });
  };

  /**
   * The whole board as one multi-page PDF: one PDF page per board
   * page, in order. Pages render offscreen from the board snapshot
   * (never by switching pages — that would broadcast a page change
   * to the room), at the same 2x size as the PNG export, with the
   * image scaled back to the board size in the PDF. Every asset
   * loads first: any image or PDF background that fails aborts the
   * whole export and shows which page failed, and nothing is
   * downloaded — a partial or wrong-looking PDF is never produced.
   */
  const exportAllPagesPdf = async () => {
    setExporting(true);
    setError(null);
    try {
      const board = await onGetBoard();
      if (board.length === 0) throw new Error("there are no whiteboard pages to export");
      const images = new Map<string, HTMLImageElement>();
      const pdfPages = new Map<string, HTMLCanvasElement>();
      for (const boardPage of board) {
        for (const element of boardPage.elements) {
          if (element.type === "image") {
            if (!images.has(element.url)) {
              const img = await loadBoardImage(fileHref(element.url), boardPage.name);
              images.set(element.url, img);
            }
          } else if (element.type === "pdf") {
            const key = pdfPageCacheKey(element.url, element.page);
            if (!pdfPages.has(key)) {
              let pageCanvas: HTMLCanvasElement;
              try {
                pageCanvas = await renderPdfPageToCanvas(
                  fileHref(element.url),
                  element.page,
                  CANVAS_WIDTH * 2,
                  CANVAS_HEIGHT * 2,
                );
              } catch {
                throw new Error(
                  "could not render the PDF background on " + boardPage.name + " for export",
                );
              }
              pdfPages.set(key, pageCanvas);
            }
          }
        }
      }
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({
        orientation: "landscape",
        unit: "px",
        format: [CANVAS_WIDTH, CANVAS_HEIGHT],
      });
      for (let i = 0; i < board.length; i++) {
        const boardPage = board[i];
        const canvas = document.createElement("canvas");
        canvas.width = CANVAS_WIDTH * 2;
        canvas.height = CANVAS_HEIGHT * 2;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("could not render " + boardPage.name + " for export");
        drawWhiteboardPage(
          ctx,
          boardPage.elements,
          { images, pdfPages },
          canvas.width,
          canvas.height,
        );
        if (i > 0) doc.addPage([CANVAS_WIDTH, CANVAS_HEIGHT], "landscape");
        doc.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      }
      downloadBlob(doc.output("blob"), whiteboardAllPagesFileName());
    } catch (err) {
      reportError(err);
    } finally {
      setExporting(false);
    }
  };

  const usesColor =
    tool === "pen" ||
    tool === "marker" ||
    tool === "rect" ||
    tool === "ellipse" ||
    tool === "line" ||
    tool === "arrow" ||
    tool === "text";
  const toolButtonClass = (active: boolean): string => {
    return (
      "rounded-full p-2 text-white cursor-pointer hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40 " +
      (active ? "bg-sky-600" : "bg-white/10")
    );
  };
  const smallButtonClass =
    "flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="absolute inset-0 z-20 flex flex-col gap-2 bg-zinc-950/95 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-white">Whiteboard</span>
        <div className="flex items-center gap-1" role="group" aria-label="Tool">
          {TOOLS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={tool === id}
              disabled={!canDraw}
              onClick={() => selectTool(id)}
              className={toolButtonClass(tool === id)}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        {usesColor && (
          <div className="flex items-center gap-1" role="group" aria-label="Colour">
            {WHITEBOARD_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title={WHITEBOARD_COLOR_LABELS[c] ?? c}
                aria-label={WHITEBOARD_COLOR_LABELS[c] ?? c}
                onClick={() => setColor(c)}
                className={
                  "h-7 w-7 rounded-full border-2 cursor-pointer " +
                  (color === c ? "border-white scale-110" : "border-transparent")
                }
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        )}
        {usesColor && (
          <div className="flex items-center gap-1" role="group" aria-label="Line width">
            {WIDTH_CHOICES.map((choice) => (
              <button
                key={choice.label}
                type="button"
                title={choice.label}
                onClick={() => setWidth(choice.width)}
                className={
                  "rounded-full px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:bg-white/20 " +
                  (width === choice.width ? "bg-sky-600" : "bg-white/10")
                }
              >
                {choice.label}
              </button>
            ))}
          </div>
        )}
        {tool === "text" && (
          <div className="flex items-center gap-1" role="group" aria-label="Text size">
            {TEXT_SIZE_CHOICES.map((size) => (
              <button
                key={size}
                type="button"
                title={"Text size " + size}
                onClick={() => setTextSize(size)}
                className={
                  "rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:bg-white/20 " +
                  (textSize === size ? "bg-sky-600" : "")
                }
              >
                {size}
              </button>
            ))}
          </div>
        )}
        {tool === "sticky" && (
          <div className="flex items-center gap-1" role="group" aria-label="Sticky note colour">
            {STICKY_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title={STICKY_COLOR_LABELS[c] ?? c}
                aria-label={STICKY_COLOR_LABELS[c] ?? c}
                onClick={() => setStickyColor(c)}
                className={
                  "h-7 w-7 rounded-full border-2 cursor-pointer " +
                  (stickyColor === c ? "border-white scale-110" : "border-transparent")
                }
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        )}
        <button
          type="button"
          title="Undo my last element"
          onClick={() => {
            onUndo().catch(reportError);
          }}
          className={smallButtonClass}
        >
          <Undo2 size={14} /> Undo
        </button>
        <button
          type="button"
          title="Redo"
          onClick={() => {
            onRedo().catch(reportError);
          }}
          className={smallButtonClass}
        >
          <Redo2 size={14} /> Redo
        </button>
        {isModerator && (
          <button
            type="button"
            title="Clear the current page for everyone"
            onClick={onClear}
            className="flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:bg-red-600"
          >
            <Trash2 size={14} /> Clear
          </button>
        )}
        <button
          type="button"
          title="Close whiteboard"
          onClick={onClose}
          className="ml-auto rounded-full bg-white/10 p-2 text-white cursor-pointer hover:bg-white/20"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          title={pagesOpen ? "Hide the page list" : "Show the page list"}
          aria-expanded={pagesOpen}
          aria-controls="whiteboard-page-list"
          onClick={() => setPagesOpen(!pagesOpen)}
          className={smallButtonClass}
        >
          Pages
          <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
            {pages.length}
          </span>
        </button>
        {isModerator && (
          <button
            type="button"
            title="Add a new page"
            aria-label="Add a new page"
            onClick={() => {
              onAddPage().catch(reportError);
            }}
            className={smallButtonClass}
          >
            <Plus size={14} />
          </button>
        )}
        {isModerator && (
          <button
            type="button"
            title={drawingEnabled ? "Pause drawing for students" : "Allow students to draw"}
            onClick={() => {
              onSetDrawing(!drawingEnabled).catch(reportError);
            }}
            className={smallButtonClass}
          >
            {drawingEnabled ? <Pause size={14} /> : <Play size={14} />}
            {drawingEnabled ? "Drawing on" : "Drawing paused"}
          </button>
        )}
        <div
          className="flex items-center gap-1 rounded-full border border-white/25 bg-white/5 px-1.5 py-1"
          role="group"
          aria-label="Import"
        >
          <button
            type="button"
            title="Add an image to the board"
            disabled={!canDraw || uploading}
            onClick={() => imageInputRef.current?.click()}
            className={smallButtonClass}
          >
            <ImagePlus size={14} /> Image
          </button>
          {isModerator && (
            <button
              type="button"
              title="Import a PDF, one board page per PDF page"
              disabled={uploading}
              onClick={() => pdfInputRef.current?.click()}
              className={smallButtonClass}
            >
              <FileUp size={14} /> PDF
            </button>
          )}
        </div>
        <div
          className="flex items-center gap-1 rounded-full border border-white/25 bg-white/5 px-1.5 py-1"
          role="group"
          aria-label="Export"
        >
          <button
            type="button"
            title="Download the current page as a PNG image"
            disabled={exporting}
            onClick={() => void exportPng()}
            className={smallButtonClass}
          >
            <Download size={14} /> PNG
          </button>
          <button
            type="button"
            title="Download the current page as a PDF"
            disabled={exporting}
            onClick={() => void exportPdf()}
            className={smallButtonClass}
          >
            <FileDown size={14} /> PDF
          </button>
          <button
            type="button"
            title="Download every page as one PDF"
            disabled={exporting}
            onClick={() => void exportAllPagesPdf()}
            className={smallButtonClass}
          >
            <Files size={14} /> All pages PDF
          </button>
        </div>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          className="hidden"
          onChange={onImageInputChange}
        />
        <input
          ref={pdfInputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={onPdfInputChange}
        />
      </div>

      {!canDraw && (
        <p className="text-xs font-semibold text-amber-300">
          Drawing is paused by the teacher — you can look, but not draw.
        </p>
      )}
      {error && (
        <p className="text-xs font-semibold text-red-300" role="alert">
          {error}
        </p>
      )}

      <div className="flex min-h-0 flex-1 gap-2">
        {pagesOpen && (
          <aside
            id="whiteboard-page-list"
            aria-label="Whiteboard pages"
            className="flex w-48 shrink-0 flex-col gap-1 overflow-y-auto rounded-xl bg-white/5 p-2"
          >
            <div className="flex items-center justify-between px-1 py-1">
              <span className="text-xs font-bold text-white">
                Pages ({pageRows.length})
              </span>
              <button
                type="button"
                title="Hide the page list"
                aria-label="Hide the page list"
                onClick={() => setPagesOpen(false)}
                className="rounded-full p-1 text-white cursor-pointer hover:bg-white/20"
              >
                <X size={14} />
              </button>
            </div>
            {pageRows.length === 0 && (
              <p className="px-1 py-1 text-xs text-zinc-400">No pages yet.</p>
            )}
            {pageRows.map((row) => (
              <div key={row.id} className="flex items-center gap-1">
                <button
                  type="button"
                  title={row.switchTitle}
                  aria-current={row.isCurrent ? true : undefined}
                  disabled={!row.canSwitch}
                  onClick={() => {
                    onSwitchPage(row.id).catch(reportError);
                  }}
                  className={
                    "min-w-0 flex-1 truncate rounded-full px-3 py-1.5 text-left text-xs font-semibold cursor-pointer disabled:cursor-not-allowed " +
                    (row.isCurrent
                      ? "bg-sky-600 text-white"
                      : "bg-white/10 text-white hover:bg-white/20 disabled:opacity-40")
                  }
                >
                  {row.name}
                </button>
                {row.canDelete && (
                  <button
                    type="button"
                    title={"Delete " + row.name + " for everyone"}
                    aria-label={"Delete " + row.name}
                    onClick={() => setDeleteTarget({ id: row.id, name: row.name })}
                    className="shrink-0 rounded-full p-1.5 text-white cursor-pointer hover:bg-red-600"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
            {isModerator && (
              <button
                type="button"
                title="Add a blank page"
                onClick={() => {
                  onAddPage().catch(reportError);
                }}
                className={smallButtonClass + " mt-1 justify-center"}
              >
                <Plus size={14} /> Page
              </button>
            )}
          </aside>
        )}
        <div className="relative min-h-0 min-w-0 flex-1">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onPointerLeave={finishDrag}
          className={
            "absolute inset-0 h-full w-full touch-none rounded-xl bg-white " +
            (tool === "text" || tool === "sticky" ? "cursor-text" : "cursor-crosshair")
          }
        />
        {textDraft !== null && (
          <div
            className="absolute z-10 w-64 rounded-lg p-2 shadow-xl"
            style={{
              left: Math.min(textDraft.x * 100, 70) + "%",
              top: Math.min(textDraft.y * 100, 70) + "%",
              backgroundColor: textDraft.kind === "sticky" ? stickyColor : "#ffffff",
            }}
          >
            <textarea
              autoFocus
              ref={draftTextareaRef}
              rows={3}
              value={draftText}
              maxLength={textDraft.kind === "text" ? TEXT_MAX_LENGTH : STICKY_MAX_LENGTH}
              placeholder={textDraft.kind === "text" ? "Write something…" : "Write a note…"}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  commitTextDraft();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  cancelTextDraft();
                }
              }}
              onBlur={() => {
                // A blur in the first moments after the draft opened
                // is the click that placed it (a browser that does
                // not suppress the compatibility mousedown), not the
                // user leaving: keep the draft and hand focus back
                // to the textarea instead of committing it empty.
                if (Date.now() - draftOpenedAtRef.current < 150) {
                  draftTextareaRef.current?.focus();
                  return;
                }
                commitTextDraft();
              }}
              className="w-full resize-none rounded border border-zinc-300 bg-white/90 p-2 text-sm text-zinc-900 outline-none"
              style={{ fontSize: textDraft.kind === "text" ? textSize : 14 }}
            />
            <p className="mt-1 text-[11px] text-zinc-500">Enter to place, Esc to cancel.</p>
          </div>
        )}
        </div>
      </div>
      <p className="text-xs text-zinc-400">
        Pen, marker, shapes, lines, arrows, text and sticky notes — everyone in the room sees the
        board live. Only a host, co-host or teacher can clear the current page, add pages, switch
        pages, delete a page or import a PDF. Open Pages in the toolbar to see the page list.
        PNG and PDF export the current page only; All pages PDF exports every page as one PDF.
      </p>
      {deleteTarget !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={"Delete " + deleteTarget.name}
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-zinc-900 p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-bold text-white">
              {"Delete " + deleteTarget.name + " for everyone?"}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              This removes the page and everything on it for everyone in the room. This cannot be
              undone.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className={smallButtonClass}>
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeletePage}
                className="flex items-center gap-1 rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Whiteboard;
