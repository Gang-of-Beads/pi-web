# Machines

Most PI WEB setups need one machine. When agents work in more than one place, add the other PI WEB machines to the PI WEB you open, and switch between them from one page. Each machine keeps its own repositories, credentials, sessions, Pi packages and plugins.

- [Machines and the list](#machines-and-the-list)
- [Auto, this browser or this server](#auto-this-browser-or-this-server)
- [Add a machine](#add-a-machine)
- [Remove a machine](#remove-a-machine)
- [What works on a selected machine](#what-works-on-a-selected-machine)
- [Credentials stay on each machine](#credentials-stay-on-each-machine)
- [Plugins follow the selected machine](#plugins-follow-the-selected-machine)
- [Update and restart machines](#update-and-restart-machines)
- [Which pages may use a machine](#which-pages-may-use-a-machine)
- [Trust boundaries](#trust-boundaries)
- [Troubleshooting](#troubleshooting)

## Machines and the list

A machine is a PI WEB runtime: a session daemon and its web/API server. The PI WEB you open is the local machine and is always listed. Other machines are ones you add with their base URL.

The list lives on the PI WEB you open, in `machines.json` in its data directory (`~/.pi-web`, or `PI_WEB_DATA_DIR`; `PI_WEB_MACHINES_FILE` moves the file). Every device that opens that PI WEB sees the same machines.

Each time a **Machines** list comes into view, in Navigate or Settings, PI WEB checks every listed machine once. A check runs to its end even if you leave the list, so the next visit opens on its answer. Nothing checks again while the list stays on screen and nothing checks on a timer: leave the list and come back for a newer answer. Hiding the page (another tab or app) and returning counts as leaving and coming back. A machine added while the list is shown is checked when it appears, and a shown list checks again when the browser comes back online. A check that gets no answer within 8 seconds is checked once more during the same visit: over plain http (an address without https, such as `localhost` or a LAN IP) a browser opens only a few connections to the PI WEB you opened, so a check can spend its time waiting behind other requests. An open modal hides machine lists outside it; the Machines section in Settings counts as shown while its machine cards are on screen. Other session and data activity continues independently.

A card shows one of three states:

- **Online** (green): the machine's PI WEB answered and reported no fault. **Online · via *name*** says that the PI WEB you opened forwards for a machine saved as **Auto** (see [below](#auto-this-browser-or-this-server)).
- **Offline** (grey): no answer within 8 seconds, twice in a row, or no way to reach the machine at all, such as a refused connection or a front proxy answering 502/503/504. Offline means PI WEB could not be reached through the chosen path, not proof that the computer is powered off.
- **Error** (red): the machine answered with a fault, such as a stopped session daemon or a server error. **Not approved** is one of them: the machine is there, but a machine saved as **This browser** has not approved the address you opened this page at.

Hover a card's state to read the reason for Error, for Offline when one is known, and for being forwarded. Availability checks only update machine cards; they do not change chat synchronization notices.

The other reads the page makes on its own about a machine also give up after 8 seconds: its health and versions, its unread sessions, its pins, its session statuses, and the session list of a machine that a plugin follows but you are not browsing. Over plain http and PI WEB's built-in https, which both use HTTP/1.1 and so give a page six connections to the PI WEB server, these reads and the Machines list's checks use at most one connection per machine and four in all, so at least two of that page's connections to the server stay free for what you open. A machine this browser reaches directly counts against the four too, although its reads use connections to that machine instead. When one of these reads runs out of time, that machine's other reads of this kind still waiting for a connection end at once; its checks keep waiting. Over HTTP/2, such as behind Tailscale Serve, nothing is held back. What such a read would have said stays unknown: the page keeps what it last knew for that machine and asks again later. Reads you start yourself, such as opening a session, sending a message, uploading, opening a terminal or Settings, or refreshing a machine there, keep their longer limits. So do the reads about the machine you are browsing, its projects and sessions, so a slow machine still loads: if the machine you are browsing is itself one that does not answer, the page can still wait on it, and over plain http the Machines list's checks can then wait behind it.

While a check runs, a card keeps the last state this browser observed for that machine and changes when the answer arrives. This browser keeps one state per machine and PI WEB server (address and base path), tied to the machine's URL and connection mode, for at most 7 days. A machine with no state kept here (new, removed and re-added, with a changed URL or connection mode, or last observed more than 7 days ago) shows an empty status line until its first check answers. A rename keeps the state; after a token change the old state shows until the first check answers. Removing a machine forgets its state. Browser plugins see only answers to the latest round of checks, as described in [the plugin API](plugin-api.md#fleet).

## Auto, this browser or this server

Each machine you add is reached one of three ways:

| | Auto (default) | This browser | This server |
| --- | --- | --- | --- |
| Who talks to the machine | Your browser when the machine answers it, otherwise the PI WEB you opened | Your browser, directly | The PI WEB you opened, which forwards the page's traffic |
| The machine must be reachable from | Either of the two | The device you browse from | The PI WEB you opened |
| Setup on the machine | None. Approve this page once to connect directly | Approve this page once, comparing a pairing code | None |
| The machine requires an [access token](install.md#require-an-access-token) | Supported: in the URL path when direct, in a header when forwarded | Supported: the token travels in the URL path | Supported: the token travels in a header |
| An authenticating proxy in front of the machine needs a token or extra headers | Use **This server** | Not supported | Supported |
| Availability is checked from | Whichever reaches it | This device | The PI WEB you opened |

**Auto** suits most setups. The page asks the machine whether it answers this page. If it does, your browser talks to it directly. The PI WEB you opened forwards when:

- the machine has not approved the address you opened this page at;
- your device cannot reach the machine;
- this page is on HTTPS and the machine is not;
- the machine runs a PI WEB older than 2.202610.5, which cannot answer a browser directly.

The page asks again each time a Machines list shows, when a connection to the machine gets no answer, and when the page comes back into view or online. It needs no reload to change over.

Choose **This browser** when the traffic must never pass through the PI WEB you opened. Choose **This server** when a proxy in front of the machine needs a token or extra headers, or when the machine requires an access token and you do not want the token in URLs (see below). **Auto** and **This browser** put the token you enter in URLs, which a proxy may write to its logs.

To change how a machine is reached, choose **Connection…** in its menu in the Machines list, or on its card in **Settings → Machines**. Machines added before **Auto** existed keep the connection they have until you change it.

When your browser talks to the machine itself, the page cannot sign in to the machine, because a cookie does not cross to another address, and a WebSocket, an image or a plugin module cannot carry a header. The page therefore puts the machine's access token in front of the path of every request it sends there: `https://machine.example:8504/access-token/<token>/api/…`. The machine removes that prefix before it handles the request. The token is then part of URLs: this browser's developer tools show it, and so do the access logs of a reverse proxy in front of the machine. PI WEB's own logs never contain it, but an error message about a plugin that failed to load from the machine can show the URL. The PI WEB you opened stores the token in `machines.json` and gives it to every page it serves, so everyone who can open that PI WEB can use the machine.

With **This server**, the token you enter is sent as an `Authorization: Bearer` header on every forwarded request: the machine's own access token, or a token its authenticating proxy needs. Extra headers have no field in the dialog; set them as `headers` in the machine's entry in `machines.json`. When the proxy and the machine's access token both need a credential, enter the proxy's token in the dialog and add the access token as a header:

```json
"headers": { "X-PI-WEB-Access-Token": "<the machine's access token>" }
```

The PI WEB you opened never forwards your browser's cookies or `Authorization` header to a machine, and never passes a machine's cookies back. Machines added before browser access existed stay on **This server**.

### HTTPS

A page opened over `https://` can only reach machines at `https://` URLs; the browser blocks plain `http://` requests from a secure page. If you open PI WEB over HTTPS, serve every machine you reach with **This browser** over HTTPS too (for example through the HTTPS reverse proxy or VPN tool you already use). **Auto** forwards for a machine that is not on HTTPS.

## Add a machine

1. Install and run PI WEB on the other machine ([install guide](install.md)), and make it reachable from your device or from the PI WEB you open, through a private path: a VPN such as Tailscale, NetBird or WireGuard, a private LAN, an SSH tunnel, or an authenticated reverse proxy.
2. In the PI WEB you open, choose **Add machine** on the Navigate page, in **Settings → Machines**, or from the action palette.
3. Enter the machine's base URL, including `http://` or `https://`. If it is served under a path prefix, include the prefix, for example `https://devbox.example.test/pi-web`. Do not put credentials, a query string or a fragment in the URL.
4. Accept the suggested name or enter your own.
5. Choose **Connect from: Auto**, **This browser** or **This server**. If the machine requires an access token, paste it into **Access token**. For **This server**, the field also takes the token an authenticating proxy needs. Then choose **Add machine** (**Request access** for **This browser**).

For **Auto** and **This browser**, the dialog then shows a six-digit pairing code and an **Open *name* to approve** link. With **Auto** you can also choose **Continue without approval**: the machine is added at once, and the PI WEB you opened forwards for it. **Auto** skips this step when your browser cannot ask the machine.

1. Open the link. If the machine requires an access token, it asks you to sign in first. It then opens the machine's own PI WEB on an approval page that names the page asking for access (its address and the name it gave) and shows a code.
2. Check that the code matches the one in the dialog, then choose **Approve**. Approving lets that page do everything you can do on the machine: run sessions, read and change files, open terminals. Approve only a page you opened yourself.
3. Back in the dialog, the machine is added as soon as the approval arrives.

A request waits up to ten minutes. If it runs out, or the machine restarts meanwhile, the dialog asks again by itself with a new code. **Deny** is final for that request: the dialog says the machine denied the page. Only the machine's own page can approve or deny; a page from another machine that the machine already approved cannot.

Approval is per page address (scheme, host and port), while the machine list is the same at every address of the PI WEB you open. If you open it under another address, such as `localhost` on one device and a VPN name on another, a machine saved as **Auto** works there at once, forwarded, and one saved as **This browser** reads **Not approved**. To approve the new address for either, open the page there and choose **Connection…** in the machine's menu, then **Save** (**Auto**) or **Request access** (**This browser**).

## Remove a machine

Remove a machine in **Settings → Machines**. Removing it deletes it from the list on the PI WEB you opened and changes nothing else on the machine: its projects, sessions and credentials stay.

For a machine your browser reaches directly, removing it also asks the machine to forget this page's access. If the machine cannot be reached at that moment, the access stays; remove it in that machine's **Settings → Machines**.

## What works on a selected machine

After you select a machine, the rest of the app works in that machine's scope:

- projects and workspaces;
- files, previews, and workspace features such as Git status and diffs;
- Pi sessions, transcripts, prompts, model controls and commands;
- activity indicators and live updates;
- terminals and terminal command runs;
- Pi package list, install, remove and update in **Settings → Pi Packages**;
- the machine's own browser plugins and their server entries.

Settings tabs name the machine they edit. Pi packages, PI WEB plugins, session daemon options, external file access, upload defaults, logs and the update command apply to the selected machine. Host, port, allowed hosts, the machine list and keyboard shortcuts stay with the PI WEB you opened. See the [configuration reference](config.md).

## Find a session on any machine

**Open session** (Cmd+P on a Mac, Ctrl+P elsewhere) searches the sessions of every machine in the list, not only the selected one. The **All machines** key beside the search box narrows it to the selected machine; this browser remembers the choice. Rows come at once from what the browser already knows and are refreshed from each machine; a machine that has not answered yet is named under the list. With nothing typed it lists live sessions, and the keyboard starts on the session you opened before the one on screen, so Cmd+P, Enter goes back to it; with a query it lists archived ones too, and starts on the best match. Up and down move, Enter opens, and opening a session on another machine selects that machine. See [the design](design/quick-open.md).

## Credentials stay on each machine

Model-provider credentials, Pi configuration and package settings, plugin settings, OAuth state, repositories and session runtimes stay on the machine that owns them. The PI WEB you open does not copy them.

- API-key provider configuration works from any page that reaches the machine.
- Subscription (OAuth) login and logout work while the machine is selected; the flow runs on that machine and the credential is written there.

A subscription flow's loopback redirect address (`http://localhost:<port>/…`) belongs to the machine, so the redirect page does not load in a browser running elsewhere:

- When the login dialog asks for a code or redirect URL, approve the login on the provider's page, copy the full URL from your browser's address bar, and paste it into the dialog.
- When the provider offers a device-code option, choose it; it needs no paste.
- A flow that offers neither cannot be completed from another device. Cancel it, then log in on the machine directly: **Open selected machine PI WEB** in the action palette opens it.

## Plugins follow the selected machine

The selected machine's session daemon decides its workspaces and active plugins; nothing is rediscovered on the PI WEB you opened. The page loads the machine's browser plugins from that machine, the way it reaches the machine, and plugin requests go back to the same machine, project and workspace.

**Settings → PI WEB Plugins** edits the selected machine's desired plugin state and compares it with what that machine's session daemon is running. A toggle applies at once on that machine, with the exceptions in [Turn plugins on and off](plugins.md#turn-plugins-on-and-off); a change that waits for a restart needs that machine's session daemon restarted, which restarting only a web/API server does not do.

Run the same PI WEB version on every machine: mixed versions are not supported for plugins. Upgrade the machines together, restart their web/API servers and session daemons, then reload the page. When a machine's plugins are incompatible or unavailable, PI WEB says so instead of running this PI WEB's plugin code in their place.

Browser and server plugins are trusted code. A server entry runs inside its machine's session daemon with that user's permissions and is not crash-isolated, so a blocking or crashing plugin can stall that machine's sessions and terminals. Add only machines whose installed plugins you trust. The offline recovery commands (`pi-web plugins disable`, `pi-web plugins safe-start`) run on the affected machine itself; see [Plugins](plugins.md) and [Offline disable and safe start](config.md#offline-disable-and-safe-start).

## Update and restart machines

**Settings → Machines → Machines and updates** lists every machine with its state and version, with **Update** and **Restart** for one machine, and **Update every machine** and **Restart every machine** for all of them. A machine's row gets its keys when the machine's own status arrives, and shows **Restart** and **Update** only where that status offers them. A machine whose installed services run another PI WEB, that could not confirm they run it, or that has no PI WEB services installed says so and to restart it the way it was started, in the words its server refuses with; a machine with no update command says to save one in Settings. **Update every machine** and **Restart every machine** send only the machines whose row offers that key, and wait until every row has its machine's status. A machine too old to report this, or whose status cannot be read, keeps both keys, and its server still refuses what it cannot do. A machine saved as **Auto** or **This browser** is read and started from your browser, so its state, version and result are what this page sees; a machine reached with **This server** is read and started by the PI WEB you opened. Each machine runs its own update; see [Update](install.md#update).

## Which pages may use a machine

Every PI WEB decides which other pages may use it from a browser:

- Its own page may do everything.
- Another site's page may only leave a request for access and read that request's state, until the machine approves the page's origin.
- An approved page gets the cross-origin headers that let it read the machine's answers, and may make every request the machine's own page can, except approving or denying access and removing another page's access.
- A write request (anything but `GET`, `HEAD` or `OPTIONS`) from an unapproved site's page is refused with `403`, and an unapproved page gets no cross-origin headers, so it cannot read the machine's answers.
- A request that does not come from a browser page, such as the traffic another PI WEB forwards (**This server**, or **Auto** while it forwards) or `curl`, is not affected. Denying a page therefore does not keep out a PI WEB that can reach the machine; an [access token](install.md#require-an-access-token) does.

The machine tells pages apart by the `Sec-Fetch-Site` and `Origin` headers the browser sets. Approved origins are kept in `machine-access.json` in the machine's data directory. **Settings → Machines → Pages allowed to connect here** lists them, each with **Remove**.

## Trust boundaries

Machines are for trusted users, trusted PI WEB servers and trusted networks. PI WEB has no user accounts: without an [access token](install.md#require-an-access-token), anyone who can reach a machine's page can use it, and with one, anyone who holds the token can.

- Reach machines over a private network, an SSH tunnel or an authenticated reverse proxy; never expose a machine directly to the public internet.
- Approve only pages you opened yourself, and remove approvals you no longer use.
- A PI WEB that holds a machine's access token (any connection) lets everyone who can use it use that machine too. Protect it at least as well as every machine it holds a token for.
- The origin check covers HTTP requests. WebSocket connections are not checked by origin yet, so the network must keep untrusted pages from reaching the machine, or the machine must require an access token.
- An approved page is never treated as signed in: a machine that turns its access token on refuses every page reaching it directly that does not send the token, approved or not.
- Treat the browser and server plugins installed on every machine as trusted code.

See [SECURITY.md](../SECURITY.md) for the threat model and how to report a vulnerability.

## Troubleshooting

- **Offline machine:** check that both its web/API server and session daemon are running and reachable from your device (**This browser**), from the PI WEB you opened (**This server**), or from either (**Auto**). Then leave the Machines list and open it again to check once more.
- **"This browser cannot reach *host*":** the URL is wrong, the machine is down, it is not reachable from this device, or the page is on HTTPS and the machine is not. Fix the URL or the network path, or choose **Auto** or **This server**.
- **Error, "What answers at this address is not PI WEB", or "This machine answered with a web page instead of data":** the saved address is not a PI WEB's base URL, such as one with a path PI WEB is not served under, or PI WEB there is too old. Behind a proxy it can also be the proxy's sign-in page, when the sign-in ran out. Open the address in a browser: it should show PI WEB. An address cannot be changed, so remove the machine and add it with the right one.
- **Not approved:** the machine is saved as **This browser** and has not approved the address you opened this page at. Choose **Connection…** in its menu, then **Request access**, or switch it to **Auto**.
- **"*host* does not answer browser access requests at this URL":** the machine runs an older PI WEB or the URL is not its base URL. Update the machine, check the URL, or choose **This server**.
- **The approval page says the request is gone:** it expired or was already answered. The dialog on the requesting page asks again by itself.
- **"*host* requires an access token":** the machine's access token is on and the dialog has none, or the one you pasted is not the machine's. Paste the machine's current token into **Access token**. A machine on PI WEB 2.202611.10 or older also counts wrong tokens and can answer "Too many failed access attempts" for up to ten minutes after you correct it.
- **"*host* requires an access token that this page does not have or that is no longer the machine's":** a machine your browser reaches directly turned its access token on or changed it. Choose **Connection…** in its menu and paste its current token.
- **"This server's access token was refused":** the token saved for the machine is missing or no longer accepted, for example after the machine rotated its token. Choose **Connection…** in its menu and paste the current token. The card keeps its Error until the next check: reopening the Machines list or choosing **Refresh selected machine**. The PI WEB you opened does not stop contacting it, so a corrected token works on that next check. A machine on PI WEB 2.202611.10 or older also counts wrong tokens and locks the address out for a while; its card's tooltip then says *This server's access token attempts are refused for now* until that machine's window has passed. A 401 from an authenticating proxy in front of a machine without an access token is shown as that proxy answered it.
- **Requests refused with "This machine has not approved the page this request came from":** the page's origin is not in the machine's approved list; see **Not approved** above.
- **Plugin compatibility errors:** upgrade the machines together, restart their web/API servers and session daemons, then reload the page.
- **Logs:** run `pi-web logs` on each machine involved; see [Where are the logs?](faq.md#where-are-the-logs).
- **A machine's session daemon cannot start:** use `pi-web plugins disable` or `pi-web plugins safe-start` on that machine; see [Offline disable and safe start](config.md#offline-disable-and-safe-start).
