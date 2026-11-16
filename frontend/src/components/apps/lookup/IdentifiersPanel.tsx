import { useState } from "react";
import { SearchIcon } from "lucide-react";
import type { CatalogInfo } from "api/rpc";
import { cn } from "cn";
import { useCopy } from "#/components/apps/CopyButton";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import {
  catalogShortName,
  formatConfidence,
  methodLabel,
  namespaceLabel,
} from "#/components/apps/format";
import { PanelHeading, PanelNote } from "#/components/apps/parts";
import type { ObjectData } from "./types";

type Identifier = ObjectData["identifiers"][number];

/** The identifiers by namespace, names first, in the API's order. */
function byNamespace(identifiers: Identifier[]) {
  const groups = new Map<string, Identifier[]>();
  for (const identifier of identifiers) {
    const list = groups.get(identifier.namespace) ?? [];
    list.push(identifier);
    groups.set(identifier.namespace, list);
  }
  return [...groups];
}

export function IdentifiersPanel({
  identifiers,
  catalogs,
}: {
  identifiers: Identifier[];
  catalogs: CatalogInfo[];
}) {
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const shown = needle
    ? identifiers.filter(
        (i) =>
          i.identifier.toLowerCase().includes(needle) ||
          namespaceLabel(i.namespace).toLowerCase().includes(needle),
      )
    : identifiers;
  const groups = byNamespace(shown);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <PanelNote>
          Every name and designation the catalogs give this object, any of which resolves to it.
          Hover one to see which catalogs list it; click to copy.
        </PanelNote>
        {identifiers.length > 12 && (
          <InputGroup className="h-9 sm:w-64">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Filter ${identifiers.length} identifiers`}
              aria-label="Filter identifiers"
            />
          </InputGroup>
        )}
      </div>

      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">No identifier matches “{filter.trim()}”.</p>
      ) : (
        // Names span the width; the other namespaces flow into columns.
        <dl className="columns-1 gap-x-8 sm:columns-2 lg:columns-3">
          {groups.map(([namespace, list]) => (
            <div
              key={namespace}
              className="mb-5 flex break-inside-avoid flex-col gap-2 [column-span:all] not-first:[column-span:none]"
            >
              <dt>
                <PanelHeading>{namespaceLabel(namespace)}</PanelHeading>
              </dt>
              <dd className="flex flex-wrap gap-1.5">
                {list.map((identifier) => (
                  <IdentifierChip
                    key={identifier.identifier}
                    identifier={identifier}
                    catalogs={catalogs}
                    prominent={namespace === "name"}
                  />
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function IdentifierChip({
  identifier,
  catalogs,
  prominent,
}: {
  identifier: Identifier;
  catalogs: CatalogInfo[];
  prominent: boolean;
}) {
  const { copied, copy } = useCopy();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => copy(identifier.identifier)}
          className={cn(
            "rounded-md border border-border bg-secondary/40 px-2 py-0.5 text-left text-[13px] transition-colors hover:border-nebula/60 hover:bg-secondary",
            prominent ? "font-medium text-foreground" : "font-mono text-foreground/85",
          )}
        >
          {identifier.identifier}
        </button>
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start gap-1">
        {copied ? (
          "Copied"
        ) : (
          <>
            {identifier.sources.map((source, i) => (
              <span key={i}>
                {catalogShortName(source.catalog, catalogs)}
                {source.release && ` ${source.release}`} · {methodLabel(source.method)} ·{" "}
                {formatConfidence(source.confidence)}
              </span>
            ))}
          </>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
