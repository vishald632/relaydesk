const sessions = [
  {
    id: 1,
    user: "Ravi Kumar",
    issue: "VPN certificate error",
    host: "BLR-LAP-204",
    os: "Windows 11",
    location: "Bengaluru",
    status: "connected",
    time: "18 min",
    risk: "Consent granted 7 min ago",
  },
  {
    id: 2,
    user: "Asha Nair",
    issue: "Payroll app frozen",
    host: "MUM-FIN-118",
    os: "Windows 10",
    location: "Mumbai",
    status: "waiting",
    time: "4 min",
    risk: "Urgent queue",
  },
  {
    id: 3,
    user: "North Kiosk 07",
    issue: "Printer driver reinstall",
    host: "DEL-KSK-007",
    os: "Windows IoT",
    location: "Delhi",
    status: "unattended",
    time: "2 hr",
    risk: "Policy approved",
  },
  {
    id: 4,
    user: "Meera Iyer",
    issue: "Outlook profile rebuild",
    host: "CHN-MAC-022",
    os: "macOS 15",
    location: "Chennai",
    status: "connected",
    time: "9 min",
    risk: "File transfer locked",
  },
  {
    id: 5,
    user: "Arjun Menon",
    issue: "Admin install request",
    host: "HYD-ENG-311",
    os: "Windows 11",
    location: "Hyderabad",
    status: "waiting",
    time: "1 min",
    risk: "Elevation required",
  },
];

const timeline = [
  ["Priya requested elevated tools on BLR-LAP-204", "Now"],
  ["Asha joined with support code 482 119", "4 min ago"],
  ["File transfer blocked by finance policy", "8 min ago"],
  ["North Kiosk 07 reconnected automatically", "17 min ago"],
  ["Session recording archived for ticket RD-1843", "24 min ago"],
];

const toolContent = {
  chat: `
    <div class="chat-log">
      <div class="message">I can see the VPN window, but it says the certificate expired.</div>
      <div class="message tech">Thanks. I am checking the certificate store now. Please keep this window open.</div>
      <div class="message">Okay, I will not touch anything.</div>
    </div>
  `,
  commands: `
    <div class="command-list">
      <button type="button">Run diagnostics bundle</button>
      <button type="button">Restart remote agent service</button>
      <button type="button">Open elevated terminal after approval</button>
      <button type="button">Collect system inventory</button>
    </div>
  `,
  files: `
    <div class="file-list">
      <button type="button">Send installer package</button>
      <button type="button">Request log folder</button>
      <button type="button">Open transfer approvals</button>
    </div>
  `,
  notes: `
    <textarea aria-label="Session notes">Confirmed user identity. VPN certificate chain appears stale. Waiting for elevation approval before renewing machine certificate.</textarea>
  `,
};

const sessionList = document.querySelector("#sessionList");
const sessionSearch = document.querySelector("#sessionSearch");
const toolPanel = document.querySelector("#toolPanel");
const toast = document.querySelector("#toast");
let activeSession = sessions[0];
let activeFilter = "all";

function renderSessions() {
  const query = sessionSearch.value.trim().toLowerCase();
  const filtered = sessions.filter((session) => {
    const matchesFilter = activeFilter === "all" || session.status === activeFilter;
    const haystack = `${session.user} ${session.issue} ${session.host} ${session.location}`.toLowerCase();
    return matchesFilter && haystack.includes(query);
  });

  sessionList.innerHTML = filtered
    .map(
      (session) => `
        <button type="button" class="session-card ${session.id === activeSession.id ? "active" : ""}" data-id="${session.id}">
          <div class="session-top">
            <strong>${session.user}</strong>
            <span class="pill ${session.status}">${session.status}</span>
          </div>
          <p>${session.issue}</p>
          <div class="session-meta">
            <span>${session.host}</span>
            <span>${session.time}</span>
          </div>
        </button>
      `,
    )
    .join("");
}

function renderDetails(session) {
  activeSession = session;
  document.querySelector("#remoteHost").textContent = session.host;
  document.querySelector("#remoteState").textContent = session.status;
  document.querySelector("#selectedStatus").textContent = `${session.status} session`;
  document.querySelector("#selectedTitle").textContent = `${session.user} • ${session.issue}`;
  document.querySelector("#selectedMeta").textContent =
    `${session.os} • ${session.location} • ${session.risk}`;
  renderSessions();
}

function renderTimeline() {
  document.querySelector("#timeline").innerHTML = timeline
    .map(([event, time]) => `<li>${event}<small>${time}</small></li>`)
    .join("");
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2600);
}

sessionList.addEventListener("click", (event) => {
  const card = event.target.closest(".session-card");
  if (!card) return;
  const session = sessions.find((item) => item.id === Number(card.dataset.id));
  if (session) renderDetails(session);
});

sessionSearch.addEventListener("input", renderSessions);

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((tab) => tab.classList.remove("active"));
    button.classList.add("active");
    activeFilter = button.dataset.filter;
    renderSessions();
  });
});

document.querySelectorAll(".tool").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tool").forEach((tool) => tool.classList.remove("active"));
    button.classList.add("active");
    toolPanel.innerHTML = toolContent[button.dataset.tool];
  });
});

document.querySelector("#copyJoinLink").addEventListener("click", async () => {
  const link = "https://relaydesk.example/join/482119";
  try {
    await navigator.clipboard.writeText(link);
    showToast("Join link copied: relaydesk.example/join/482119");
  } catch {
    showToast("Join link ready: relaydesk.example/join/482119");
  }
});

document.querySelector("#newSession").addEventListener("click", () => {
  showToast("Support code created: 482 119. Waiting for customer to join.");
});

renderSessions();
renderDetails(activeSession);
renderTimeline();
toolPanel.innerHTML = toolContent.chat;
