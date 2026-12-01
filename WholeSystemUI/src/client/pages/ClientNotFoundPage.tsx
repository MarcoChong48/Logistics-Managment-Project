import { NotFoundPage } from "../../shared/pages/NotFoundPage";

export function ClientNotFoundPage() {
  return <NotFoundPage pagesOf="a Client" startTo="/client/overview" startLabel="Open the overview" />;
}
