// The sidebar is the same screen as the popup, hosted in a side panel: one
// template, one stylesheet, one controller.
import "../../ui/styles/index"
import { renderSettingsScreen } from "../../ui/settingsView"

const root = document.getElementById("app")
if (root) root.innerHTML = renderSettingsScreen({ frame: "sidebar" })

void import("../../ui/settingsUi")
