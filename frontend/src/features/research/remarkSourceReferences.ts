import type { Root, RootContent, PhrasingContent, Link, Nodes } from 'mdast'

// Link explicit paper identifiers without inferring which source supports a claim.
export function remarkSourceReferences({ numeric = false }: { numeric?: boolean } = {}) {
  return (tree: Root) => {
    const walk = (parent: Root | RootContent | PhrasingContent) => {
      if (
        !('children' in parent) ||
        ['link', 'linkReference', 'code', 'inlineCode'].includes(parent.type)
      )
        return
      const children: (RootContent | PhrasingContent)[] = []
      for (const child of parent.children) {
        if (child.type !== 'text') {
          walk(child)
          children.push(child)
          continue
        }
        let offset = 0
        const pattern = /\[(\d+)\]|\[arxiv:\s*(\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}(?:v[1-9]\d*)?)\]/gi
        for (const match of child.value.matchAll(pattern)) {
          if (match[1] && !numeric) continue
          const index = match.index ?? 0
          if (index > offset)
            children.push({ type: 'text', value: child.value.slice(offset, index) })
          children.push({
            type: 'link',
            url: match[2] ? 'https://arxiv.org/abs/' + match[2] : '#research-citation-' + match[1],
            children: [{ type: 'text', value: match[2] ? 'arXiv:' + match[2] : match[1] }],
          })
          offset = index + match[0].length
        }
        if (offset < child.value.length)
          children.push({ type: 'text', value: child.value.slice(offset) })
      }
      parent.children = children as typeof parent.children
    }
    walk(tree)
    const definitions = new Map(
      tree.children
        .filter((node) => node.type === 'definition')
        .map((node) => [node.identifier.toLowerCase(), node.url]),
    )
    const links = (node: Nodes): Link[] => {
      if (node.type === 'link' && /^https?:/i.test(node.url)) return [node]
      if (node.type === 'linkReference') {
        const url = definitions.get(node.identifier.toLowerCase())
        if (url && /^https?:/i.test(url)) return [{ type: 'link', url, children: node.children }]
      }
      return 'children' in node ? node.children.flatMap(links) : []
    }
    const notes = new Map(
      tree.children
        .filter((node) => node.type === 'footnoteDefinition')
        .map((node) => [node.identifier.toLowerCase(), links(node)]),
    )
    const removeFootnotes = (parent: Root | RootContent | PhrasingContent) => {
      if (!('children' in parent)) return
      const children: (RootContent | PhrasingContent)[] = []
      for (const child of parent.children) {
        if (child.type === 'footnoteDefinition') continue
        if (child.type === 'footnoteReference') {
          for (const link of notes.get(child.identifier.toLowerCase()) ?? [])
            children.push({ type: 'text', value: ' ' }, link)
        } else {
          removeFootnotes(child)
          children.push(child)
        }
      }
      parent.children = children as typeof parent.children
    }
    removeFootnotes(tree)
    return tree
  }
}
