import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import type { CategoryTreeNode } from '../hooks/catalog.pure';

export interface CategorySelectProps {
  id: string;
  nodes: readonly CategoryTreeNode[];
  value: string;
  onValueChange: (value: string) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  placeholder?: string;
  disabled?: boolean;
  triggerClassName?: string;
  extraOption?: { readonly value: string; readonly label: string };
  showParentCaption?: boolean;
}

const MAX_INDENT_DEPTH = 5;

export function CategorySelect({
  id,
  nodes,
  value,
  onValueChange,
  ariaLabel,
  ariaLabelledBy,
  placeholder,
  disabled,
  triggerClassName,
  extraOption,
  showParentCaption = true,
}: CategorySelectProps) {
  const selectedNode = nodes.find((node) => String(node.category.id) === value);
  const captionId =
    showParentCaption && selectedNode?.parentPath ? `${id}-parent-path` : undefined;

  return (
    <>
      <Select disabled={disabled} onValueChange={onValueChange} value={value}>
        <SelectTrigger
          aria-describedby={captionId}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className={triggerClassName}
          id={id}
          title={selectedNode?.path}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {extraOption ? (
            <SelectItem value={extraOption.value}>{extraOption.label}</SelectItem>
          ) : null}
          {nodes.map((node) => (
            <SelectItem
              key={node.category.id}
              style={{
                paddingLeft: `${2 + Math.min(node.depth, MAX_INDENT_DEPTH) * 0.875}rem`,
              }}
              title={node.path}
              value={String(node.category.id)}
            >
              {node.category.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {captionId && selectedNode?.parentPath ? (
        <p className="truncate text-xs text-muted-foreground" id={captionId}>
          {selectedNode.parentPath}
        </p>
      ) : null}
    </>
  );
}
