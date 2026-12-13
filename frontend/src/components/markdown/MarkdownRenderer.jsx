import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import CodeBlock from './CodeBlock'

function MarkdownRenderer({ content }) {
  return (
    <div className="markdown-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre({ children }) {
            return <CodeBlock>{children}</CodeBlock>
          },

          h1({ children }) {
            return (
              <h1 className="text-xl font-bold mt-6 mb-3 text-gray-100">
                {children}
              </h1>
            )
          },

          h2({ children }) {
            return (
              <h2 className="text-lg font-semibold mt-5 mb-2 text-gray-100">
                {children}
              </h2>
            )
          },

          h3({ children }) {
            return (
              <h3 className="text-base font-semibold mt-4 mb-2 text-gray-100">
                {children}
              </h3>
            )
          },

          p({ children }) {
            return (
              <p className="mb-3 leading-7 text-gray-200">
                {children}
              </p>
            )
          },

          blockquote({ children }) {
            return <blockquote className="markdown-quote">{children}</blockquote>
          },

          table({ children }) {
            return <div className="markdown-table-wrap"><table>{children}</table></div>
          },

          del({ children }) {
            return <del className="markdown-deleted">{children}</del>
          },

          ul({ children }) {
            return (
              <ul className="list-disc pl-6 mb-4 space-y-2 text-gray-200">
                {children}
              </ul>
            )
          },

          ol({ children }) {
            return (
              <ol className="list-decimal pl-6 mb-4 space-y-2 text-gray-200">
                {children}
              </ol>
            )
          },

          li({ children }) {
            return (
              <li className="pl-1 leading-7">
                {children}
              </li>
            )
          },

          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="markdown-link text-blue-400 hover:text-blue-300 underline underline-offset-2"
              >
                {children}
              </a>
            )
          },

          strong({ children }) {
            return (
              <strong className="markdown-strong font-semibold text-white">
                {children}
              </strong>
            )
          },

          hr() {
            return <hr className="my-5 border-gray-700" />
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}

export default MarkdownRenderer
