// Install an unpacked build as a temporary add-on through the Firefox remote
// debugging protocol (RDP), the same mechanism `about:debugging` and web-ext
// use. Runs in the Node container; Firefox runs on the host and the caller
// passes its host filesystem path, because Firefox is the process that reads
// the directory.
//
//   node scripts/rdp-install-addon.mjs <port> <addon-path>
//
// Firefox must be started with `--start-debugger-server <port>` and a profile
// where `devtools.debugger.remote-enabled` is true, otherwise nothing listens.

import net from "node:net"

const [portArg, addonPath] = process.argv.slice(2)
const port = Number(portArg)

if (!port || !addonPath) {
	console.error("usage: node rdp-install-addon.mjs <port> <addon-path>")
	process.exit(2)
}

const socket = net.createConnection({ host: "127.0.0.1", port })
let buffer = Buffer.alloc(0)
let stage = "greeting"
let addonsActor = ""

const timer = setTimeout(() => fail("timed out waiting for Firefox"), 15000)

function send(message) {
	const body = Buffer.from(JSON.stringify(message), "utf8")
	// RDP over TCP frames every packet as "<byte length>:<json>".
	socket.write(Buffer.concat([Buffer.from(`${body.length}:`, "utf8"), body]))
}

function fail(reason) {
	clearTimeout(timer)
	console.error(reason)
	socket.destroy()
	process.exit(1)
}

function handle(message) {
	if (message.error) {
		fail(`Firefox replied with an error: ${message.error}`)
	}

	if (stage === "greeting") {
		stage = "root"
		send({ to: "root", type: "getRoot" })
		return
	}

	if (stage === "root") {
		addonsActor = message.addonsActor
		if (!addonsActor) {
			fail("Firefox did not expose an add-ons actor")
		}
		stage = "install"
		send({
			to: addonsActor,
			type: "installTemporaryAddon",
			addonPath,
			openDevTools: false
		})
		return
	}

	if (stage === "install") {
		clearTimeout(timer)
		const id = message.addon?.id
		console.log(`Installed ${addonPath} as a temporary add-on${id ? ` (${id})` : ""}`)
		socket.end()
		process.exit(0)
	}
}

socket.setNoDelay(true)

socket.on("data", chunk => {
	buffer = Buffer.concat([buffer, chunk])

	while (true) {
		const separator = buffer.indexOf(0x3a)
		if (separator < 1) {
			return
		}
		const length = Number(buffer.subarray(0, separator).toString("utf8"))
		if (!Number.isInteger(length) || length < 0) {
			fail("could not parse an RDP packet length")
		}
		if (buffer.length < separator + 1 + length) {
			return
		}
		const payload = buffer.subarray(separator + 1, separator + 1 + length)
		buffer = buffer.subarray(separator + 1 + length)

		let message
		try {
			message = JSON.parse(payload.toString("utf8"))
		} catch (error) {
			fail(`could not parse an RDP packet: ${error}`)
		}
		handle(message)
	}
})

socket.on("error", error => fail(`could not talk to Firefox: ${error.message}`))
