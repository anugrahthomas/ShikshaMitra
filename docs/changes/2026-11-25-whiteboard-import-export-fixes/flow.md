# Flow — whiteboard import/export fixes

## PDF import flow (Error 1)

1. Moderator picks a PDF in the Import bubble. handlePdfFile uploads it with onUploadFile (POST /board-files through the gateway) and gets back the attachment with its gateway-path url.
2. handlePdfFile calls getPdfPageCount(fileHref(attachment.url)) — fileHref appends the roomId+socketId proof query.
3. getPdfPageCount calls loadPdfDocument(url), which builds pdfDocumentParams(url) = { url } and calls getDocument({ url }). Before this fix it called getDocument(url) with the bare string, and pdfjs-dist 6.x threw before fetching anything.
4. pdf.js fetches the PDF cross-origin (frontend :5173 to gateway :3000). The gateway cors middleware sends Access-Control-Allow-Origin for the frontend origin and answers any Range preflight; the media-service download route sends the same header itself. The proof query still gates the download (403 without it).
5. getPdfPageCount returns numPages; handlePdfFile rejects PDFs over 50 pages, otherwise onAddPdf(url, pageCount) creates one board page per PDF page on the server.
6. Every client renders each new page background through renderPdfPageToCanvas, which flows through the same loadPdfDocument (and the same { url } call) and caches the rendered canvas per page.

## Image import flow (Error 2, import side)

1. User picks an image in the Import bubble. handleImageFile uploads it the same way and calls loadImageSize(fileHref(attachment.url)).
2. loadImageSize creates an Image with crossOrigin = "anonymous" and reads naturalWidth/naturalHeight on load. Before this fix it loaded without crossOrigin; the size read worked either way, but the load ran in a different CORS mode from the board load.
3. The image element is placed on the board; the page-asset useEffect creates the cached Image (also crossOrigin = "anonymous") and draws it on the board canvas. A failed load now evicts the cache entry so the next render retries.

## Export flows (Error 2, export side)

- PNG export: renderOffscreen(2) draws the current page (images from the anonymous-loaded cache, PDF backgrounds from pdf.js-rendered canvases) onto a fresh canvas, then canvasToPngBlob calls toBlob. Before this fix the canvas was tainted by the non-anonymous images and toBlob threw.
- Current-page PDF export: the same offscreen canvas goes through canvas.toDataURL into jsPDF. A tainted canvas throws at toDataURL too.
- All-pages PDF export: exportAllPagesPdf fetches the board snapshot, loads every image with loadBoardImage (crossOrigin = "anonymous", rejects naming the page on failure) and every PDF background with renderPdfPageToCanvas, draws each page offscreen, and adds each canvas to jsPDF with toDataURL. Any failed asset aborts the whole export with the page named and nothing downloaded.

## Download route flow (server)

GET /board-files/:id (and the identical GET /chat-files/:id): the handler first sets Access-Control-Allow-Origin to config.corsOrigin via fileDownloadCorsHeaders, then checks the id shape and the record, then the roomId+socketId proof (403 without it), then sends the file with its Content-Type and Content-Disposition. Through the gateway the same header is also set by the gateway cors middleware; express-http-proxy copies upstream headers with res.set, so one value reaches the browser either way.
