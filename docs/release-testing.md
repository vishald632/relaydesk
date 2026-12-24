# RelayDesk release rule

**Keep the candidate on hold until every required check passes on the same commit and Windows package.** A failure, a skipped test, or missing evidence keeps the release on hold. Fix the issue, add a regression test and repeat the affected checks on the new build. Keep customer rollout disabled during qualification.

## Automated rehearsal

Start with a clean Git checkout and Node 24. Run `npm ci`, then follow the Subscription release checks workflow to install Playwright and Chromium separately from the app dependencies. Run `npm run test:release` on that checkout. A rebuild that changes the committed files fails the check. The pull request workflow runs this command. It builds the app, checks access and product behavior, migrates a fresh local D1 database, exercises Worker fixtures, performs a deployment dry run and runs the browser tests. See `test-results/release-checks.json` for stage results. A missing, incomplete or failed report blocks release.

Check the Windows build workflow on the same candidate. It builds the desktop agent and viewer, runs policy and input tests, and packages a development installer for controlled testing. The simulated input tests never operate a real PC. Record the source commit, installer version and SHA-256, test environment, operator, date and result for each row below. Use disposable accounts, a blank editor and nonsensitive test data. Keep passwords, typed content and screen captures of customer data out of evidence.

## Required acceptance checks

| Area | Exercise | Pass condition |
| --- | --- | --- |
| Production package | Verify publisher and installer signatures, version and previous approved rollback package. Install on clean Windows 10 and 11 test PCs. | Signatures and versions match. Both agents enroll and reconnect after reboot. Development signing fails this gate. |
| Accounts | On the matching staging build, test signup, email delivery, login, MFA, password reset, invitation, suspension, expiry and renewal. | Correct application access at each step. Other companies' devices, results and recordings stay inaccessible. |
| Browser and media | Use Chrome, Edge and a phone. Test direct and relayed video, resize, fullscreen, monitor selection on both displays, view only, disconnect and reconnect. | The correct image and cursor return. View only never sends input. Losing focus during drag or while holding Shift leaves no stuck controls. |
| Other remote tools | Repeat the input sequence below with UltraViewer, AnyDesk and TeamViewer separately. Test the tool on the supported PC and on the PC hosting the RelayDesk browser. | Every ordinary session works. An explicit input lock is respected. A Windows rejection is visible. A filtered event without a Windows error requires manual observation. |
| Shared sessions | Two control-authorized users plus a view-only user join the same device. Alternate clicks and type at the same time. Disconnect one user, reconnect, revoke control and repeat. | Each authorized user can use the shared cursor and keyboard. A drag stays with its owner. Each user's disconnect releases only their held controls. Revoked or view-only users cannot send input. |
| Operations and privacy | Test clipboard opt-in, both transfer directions, recording and playback, pause, local restore, expiry, consent and audit records. | Permissions are honored. Local controls return on disconnect. Event history contains no typed content. |
| Jobs and updates | On an isolated fleet, run mixed online/offline jobs and test rollback, failure pause, Canary, General and Hold. Upgrade a real signed agent, restart and verify video and input. | Terminal results stop showing as running. Counts agree per company and across the platform. Hold is excluded, failed upgrades roll back and the previous agent reconnects. |
| Release environment | Check migration order, session keys, mail delivery, relay health, monitoring, backups and rollback. Test payment success, failure and duplicate events in a provider sandbox if checkout is enabled. | Evidence matches the intended environment and a recovery rehearsal succeeds. |

### Input sequence

1. Start with RelayDesk alone. Click a blank editor, type a short test line with shifted digits and punctuation, use both Shift keys, press Caps Lock twice and scroll. Right-click, double-click and drag a selection. Repeat on the second display.
2. Repeat with the second tool open but idle, connected with ordinary input, and connected first in the reverse order. Switch away while holding Ctrl, release it, return and click the editor. The next key must type normally. Record which PC runs each tool and its version.
3. On a disposable PC with a local operator present, exercise the other tool's input lock and a desktop lock. RelayDesk must respect the restriction. After the local operator restores normal access, select **Retry input** if offered. No earlier text or clicks may replay. Verify a fresh click and new typing.
4. Repeat with a brief connection loss and a second authorized RelayDesk user. Confirm the shared user retains only shared permissions and the first user can still work. Mark any missed key, misplaced click, stuck modifier, blank screen or unexplained disconnect as a failure.

After qualification, start with a designated test cohort. At 0% General, eligible Canary computers can still receive updates. Check health, rollback signals and customer support reports before each increase.

## Vendor references

- [Microsoft Windows input delivery and restrictions](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput)
- [AnyDesk session permissions](https://support.anydesk.com/session-settings)
- [TeamViewer remote session toolbar](https://www.teamviewer.com/en/global/support/knowledge-base/teamviewer-remote/remote-control/remote-session-toolbar/)
- [UltraViewer support and local control](https://www.ultraviewer.net/en/faq.html?filter=security)
