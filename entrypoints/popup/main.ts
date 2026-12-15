// The settings screen is built by `ui/settingsView.ts`, then the controller
// wires it up. The controller is imported dynamically on purpose: it looks up
// every element at module scope, so a static import would run against an empty
// document and leave all of its references null.
import "../../ui/styles/index"
import { renderSettingsScreen } from "../../ui/settingsView"

const root = document.getElementById("app")
if (root) root.innerHTML = renderSettingsScreen({ frame: "popup" })

void import("../../ui/settingsUi")
