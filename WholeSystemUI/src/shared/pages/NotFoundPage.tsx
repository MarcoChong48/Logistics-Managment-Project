import { SearchX } from "lucide-react";
import { ButtonLink, EmptyState, PageHeader, Slip } from "../components/ui";

/** "Page not found" inside a role's frame: names the role's pages and leads back to its start page. */
export function NotFoundPage({ pagesOf, startTo, startLabel }: { pagesOf: string; startTo: string; startLabel: string }) {
  return (
    <>
      <PageHeader title="Page not found" />
      <Slip>
        <EmptyState
          icon={<SearchX aria-hidden="true" className="size-7" />}
          title={`This address does not lead to ${pagesOf} page.`}
          action={
            <ButtonLink level="main" to={startTo}>
              {startLabel}
            </ButtonLink>
          }
        >
          Check the address, or choose a page in the menu.
        </EmptyState>
      </Slip>
    </>
  );
}
