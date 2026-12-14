import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import { CopyButton } from './primitives'
export default function JsonView({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2) ?? 'null'
  return (
    <div className="json-view">
      <div className="json-toolbar">
        <span>JSON</span>
        <CopyButton text={text} compact label="Copy raw JSON" />
      </div>
      <ReactMarkdown rehypePlugins={[rehypeHighlight]}>
        {'\`\`\`json\n' + text + '\n\`\`\`'}
      </ReactMarkdown>
    </div>
  )
}
