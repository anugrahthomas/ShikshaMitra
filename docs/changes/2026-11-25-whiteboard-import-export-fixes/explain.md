# Explained — whiteboard import/export fixes

## The PDF error, in plain terms

The whiteboard uses a library called pdf.js to read PDFs. The code asked it to open a file by handing it just the file address, like passing someone a street address on a slip of paper. That worked in the older version of the library — but the version installed here (6.5) wants the address inside a labelled envelope instead, and when it gets a bare address it complains that no address was given at all. That is the "expected either data, range, or url" message: the library never even tried to download the file.

The fix hands pdf.js the labelled envelope every time, and checks the address is not blank first so a missing file gets a clear message instead of the library's confusing one. Importing a PDF, showing a PDF page as a board background, and exporting a board that contains a PDF page all go through this one spot, so one fix covers all three.

## The tainted-canvas error, in plain terms

When the board draws a picture, the browser remembers where the picture came from. The pictures live on a different address from the whiteboard page itself (the whiteboard runs on port 5173, the files come through the gateway on port 3000), so the browser treats them as foreign. A foreign picture can be shown on screen, but the moment it is painted onto a canvas, the browser marks that canvas as tainted and refuses to let anything read the canvas back out — which is exactly what exporting does (turning the canvas into a PNG file or a PDF page).

The fix tells the browser to fetch each picture in a stricter, permission-checked way (called an anonymous cross-origin load). The server has to agree to that kind of fetch by sending back a header that says this file may be read from the whiteboard page. Both halves were needed: the stricter fetch on its own would have failed outright without the header, and the header on its own would not have un-tainted the old loads. The gateway already sent that header for these files; the file server now sends it as well, so the files work whether they arrive through the gateway or directly. The room-membership check on every download is unchanged — the header only says who may read the file, not who may have it.

## What to try

Import a PDF and an image, draw on the board, then export PNG, current-page PDF, and all-pages PDF. All three downloads should succeed with the pictures and PDF pages in them. Chat picture previews are unaffected.
