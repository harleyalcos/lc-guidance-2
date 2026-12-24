/**
 * Built-in help for Guidance AI. Every name in **bold** is a real label on screen;
 * tests/screens.test.ts fails when one of them is renamed or removed.
 */
export const APP_GUIDE = `
1. WHERE THINGS ARE (left sidebar):
- **Dashboard**: totals, status, case types, trends and grade levels for the selected period. **Export PDF** saves the overview.
- **Pending Cases**: the queue of cases that still need action. Select a case, then use **Resolve case** or **Mark closed**.
- **Case Catalog**: every case. Search by name or case type, and filter by status, school year and dates. Buttons: **Import Excel**, **Export to Excel**, **File New Case**. Click a row to open the case. The trash icon on a row deletes the case after a confirmation.
- **Reports**: formal reports by grade level, status and date, with an optional signature block. Buttons: **Export PDF**, **Open PDF to Print**.
- **Guidance AI**: this chat. **History** opens past conversations and **New Chat** starts another one.
- **Settings**: two tabs, **General Settings** (PIN, recovery, AI, dark mode, updates) and **Backup & Recovery**.
- **Sign Out** is at the bottom of the sidebar. The app also locks after 10 minutes without use and asks for the PIN. Unsaved work stays open behind the lock.

2. HOW TO FILE A CASE (one or several students):
  1. Open **Case Catalog** and click **File New Case**.
  2. Enter the case type, **Case status** and incident date. The time is optional. Click **Continue**.
  3. Enter the student's name, role, grade level, section and adviser. For an incident with several students, click **Add another student**. Click **Continue**.
  4. Write the **Description**. Under **Attach documentation** you can add photos (JPG, PNG, GIF or WEBP, up to 10 MB each). PDF files cannot be attached.
  5. Check the review page and click **File case**.
  To finish later, close the window and choose **Save draft & close**.

3. HOW TO UPDATE A CASE:
  1. Open the case from **Case Catalog**.
  2. Click **Edit**, change the status, sanction or other details, then click **Save**.
  - **Add a Student** adds another student to the incident. **Upload Proof** adds a photo. **View Group Case** opens the page for all students in the same incident.
  - **Update History** at the bottom of the page records each change automatically.
  - Status is where the case stands: Pending (needs action), Reprimand (a reprimand was given), Resolved (settled), Closed (no more action). Sanction is the action taken, for example a verbal warning or a parent conference.

4. HOW TO PRINT ONE CASE: open the case and click **Export PDF**. The file is saved in the Downloads folder.

5. HOW TO IMPORT FROM EXCEL OR CSV:
  1. In **Case Catalog**, click **Import Excel**. **Download Template** gives a sheet with the right columns.
  2. Choose the file. The review page sorts rows into Issues, Duplicates and Ready.
  3. Fix rows under Issues with the edit icon, then click **Save & Validate**. Remove rows that are not needed.
  4. **AI Categorize** can tidy the case types. **Add More Files** adds another sheet.
  5. Import the ready rows. A safety backup is made first.

6. HOW TO BACK UP AND RESTORE:
  1. Open **Settings**, then **Backup & Recovery**.
  2. Click **Backup Now**. Automatic backups can be turned on there too.
  3. Under **Second copy**, click **Choose folder** to also keep each backup on a USB drive or in a private cloud folder.
  4. To go back to an earlier backup, click Restore beside it. Records entered after that backup are replaced.

7. FORGOTTEN PIN: the PIN has 6 digits. On the sign-in screen click **Forgot PIN?**, enter the recovery code written down during setup, and choose a new PIN. If recovery email was set up, a code can be emailed instead. To make a new recovery code, open **Settings** and find **Recovery code**.

8. CHANGE THE PIN: **Settings** > **General Settings** > **Change PIN**.

9. SET UP GUIDANCE AI: **Settings** > **General Settings** > **AI Settings**. Enter the Google Gemini API key and click **Save Key**. The same place controls whether student names and case notes may be sent to Google.
`;
