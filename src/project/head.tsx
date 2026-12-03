// A private tool: no page is meant for search engines.
export default function Head() {
  return <meta name="robots" content="noindex, nofollow" />
}
