declare module "css-tree" {
  export interface CssNode {
    type: string;
    name?: string;
    property?: string;
    value?: CssNode | string;
    prelude?: CssNode | null;
    block?: CssNode | null;
    children?: List;
  }

  export interface ListItem {
    data: CssNode;
  }

  export interface List {
    remove(item: ListItem): ListItem;
    toArray(): CssNode[];
  }

  export function parse(
    input: string,
    options?: {
      parseAtrulePrelude?: boolean;
      parseRulePrelude?: boolean;
      parseValue?: boolean;
      parseCustomProperty?: boolean;
      context?: string;
    }
  ): CssNode;

  export function walk(
    ast: CssNode,
    options: {
      enter?: (node: CssNode, item: ListItem | null, list: List | null) => void;
    }
  ): void;

  export function generate(ast: CssNode): string;
}
