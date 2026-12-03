import * as vscode from "vscode";

const VIEW_ID = "libraryShelves";

export async function collapseAll(): Promise<void> {
   await vscode.commands.executeCommand(`workbench.actions.treeView.${VIEW_ID}.collapseAll`);
}
