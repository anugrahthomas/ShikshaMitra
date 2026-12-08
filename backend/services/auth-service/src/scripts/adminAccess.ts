import { disconnectDb } from "../db.js";
import { setAdminAccessForEmail } from "../store/userStore.js";

const [action, email, ...extra] = process.argv.slice(2);

try {
  if ((action !== "grant" && action !== "revoke") || !email?.trim() || extra.length) {
    throw new Error("Usage: npm run admin:access -- <grant|revoke> <account-email>");
  }
  if (!(await setAdminAccessForEmail(email, action === "grant"))) {
    throw new Error(action === "grant" ? "Active account not found." : "Account not found.");
  }
  console.log(action === "grant" ? "Administrator access granted." : "Administrator access revoked.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not update administrator access.");
  process.exitCode = 1;
} finally {
  await disconnectDb();
}
