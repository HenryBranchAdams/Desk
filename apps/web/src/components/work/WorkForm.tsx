import { T } from "gt-react";
import { useRef, useState, type ReactNode, type Ref } from "react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogFooter } from "../ui/dialog";

// Block a second submission immediately, before disabled controls render.
export function useWorkSubmission() {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(fallback: string, action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      await action();
    } catch {
      setError(fallback);
    }
    busy.current = false;
    setSaving(false);
  }

  return { error, setError, saving, submit };
}

// Native composer drafts persist once prepared. Guard text while it's still
// in a preparation sheet, including a click outside the form or Escape.
export function WorkForm({
  ref,
  dirty,
  saving,
  close,
  action,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  dirty: boolean;
  saving: boolean;
  close: () => void;
  action: ReactNode;
  children: ReactNode;
}) {
  const [confirm, setConfirm] = useState(false);
  function dismiss() {
    if (saving) return;
    if (dirty) setConfirm(true);
    else close();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogPopup ref={ref} data-work-panel="" className="sm:max-w-lg">
        {children}
        <DialogFooter>
          <Button variant="ghost" onClick={dismiss} disabled={saving}>
            {action ? <T>Cancel</T> : <T>Close</T>}
          </Button>
          {action}
        </DialogFooter>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>
                <T>Discard what you’ve written?</T>
              </AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="outline" />}>
                <T>Keep writing</T>
              </AlertDialogClose>
              <Button variant="destructive" onClick={close}>
                <T>Discard</T>
              </Button>
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      </DialogPopup>
    </Dialog>
  );
}
