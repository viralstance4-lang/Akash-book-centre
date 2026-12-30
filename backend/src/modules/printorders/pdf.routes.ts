import { Router } from "express";
import authMiddleware from "../../middleware/auth.middleware";
import { downloadFile, downloadZip, getFileLink, getZipLink, viewFile } from "./pdf.controller";

const pdfRouter = Router();

// Opened by plain browser navigation — authorized by the signature in the link
pdfRouter.get("/zip/:printOrderId", downloadZip);

// All routes below require authentication — the controller additionally checks
// that the requesting user owns the print order (or is ADMIN)
pdfRouter.use(authMiddleware);

pdfRouter.get("/link/:fileId",           getFileLink);
pdfRouter.get("/zip-link/:printOrderId", getZipLink);

// Relay the file through this server — kept for browser tabs opened before the links above existed
pdfRouter.get("/view/:fileId",     viewFile);
pdfRouter.get("/download/:fileId", downloadFile);

export default pdfRouter;
