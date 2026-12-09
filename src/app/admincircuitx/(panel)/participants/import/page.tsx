import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { clearParticipants } from "../actions";
import { ImportClient } from "./ImportClient";

const ERRORS: Record<string, string> = {
  confirm: "Nothing was deleted. Type the word DELETE exactly to confirm.",
  failed: "Something went wrong. Nothing was deleted.",
};

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <>
      {error && ERRORS[error] && <p className="aalert" role="alert">{ERRORS[error]}</p>}
      <ImportClient />
      <details className="pt-danger pt-clear">
        <summary>Delete all teams and participants</summary>
        <ActionForm action={clearParticipants}>
          <span className="amuted">Use this to clear test data before importing the real file. It permanently removes every team and every participant. Type <b>DELETE</b> to confirm.</span>
          <label className="sr" htmlFor="pt-confirm">Type DELETE to confirm</label>
          <input id="pt-confirm" className="ainput" name="confirm" placeholder="DELETE" autoComplete="off" required />
          <SubmitButton className="ab ab-danger ab-sm" type="submit">Delete everything</SubmitButton>
        </ActionForm>
      </details>
    </>
  );
}
