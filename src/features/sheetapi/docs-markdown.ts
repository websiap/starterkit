import type { GoogleClient } from './google-auth'
import { sheetRange } from './sheets'

export async function spreadsheetDocs(google: GoogleClient, id: string, endpointId: string, origin: string, tzOffset: number) {
  const spreadsheet = await google.getSpreadsheet(id)
  const names = spreadsheet.sheets.map(({ properties }) => properties.title)
  const values = names.length ? (await google.batchGetValues(id, names.map(name => sheetRange(name, 'A1:ZZ1')))).valueRanges : []
  const sheets = names.map((name, i) => ({ name, headers: values[i]?.values?.[0]?.map(value => String(value ?? '')) ?? [] }))
  const title = spreadsheet.properties.title
  const url = `${origin}/api/v1/${encodeURIComponent(endpointId)}`
  const firstColumn = sheets[0]?.headers[0] || 'id'
  const columnPath = `${url}/${encodeURIComponent(firstColumn)}/someValue`
  const rows = sheets.map(({ name, headers }) => `| ${tableCell(name)} | ${headers.length ? headers.map(tableCell).join(', ') : '*No headers found*'} |`).join('\n')
  const markdown = `# API Documentation for Spreadsheet: ${title.replace(/\r?\n/g, ' ')}

Base URL: \`${url}\`

## Available Sheets

| Sheet Name | Columns |
|------------|---------|
${rows}

## Endpoints

### Read Data
\`GET ${url}\`

| Parameter | Description | Default |
|-----------|-------------|---------|
| \`sheet\` | Sheet name | First available sheet |
| \`limit\` | Max rows to return | \`null\` |
| \`offset\` | Skip N rows | \`0\` |
| \`sort_by\` | Column to sort by | \`null\` |
| \`sort_order\` | \`asc\`, \`desc\`, or \`random\` | \`asc\` |
| \`cast_numbers\` | Comma-separated columns to cast to numbers (also sorts them by size) | \`[]\` |
| \`single_object\` | Return first row as object instead of array | \`false\` |

### Search (AND logic)
\`GET ${url}/search?column1=value1&column2=value2\`

- Wildcard: \`name=Jo*\`
- Negation: \`name=!Tom\`
- Comparison: \`age=>18\`, \`age=<30\`, \`age=>=18\`, \`age=<=30\`
- Multiple conditions: \`id[]=>1&id[]=<10\`

### Search (OR logic)
\`GET ${url}/search_or?column1=value1&column1=value2\`

### Get Row by Column Value
\`GET ${columnPath}\`

### Create Rows
\`POST ${url}\`

\`\`\`json
${JSON.stringify({ data: [{ [firstColumn]: 'value1', other_column: 'value2' }] }, null, 2)}
\`\`\`

### Update Rows
\`PATCH ${columnPath}\`

\`\`\`json
{
  "data": { "some_column": "new_value" }
}
\`\`\`

### Delete Rows
\`DELETE ${columnPath}\`
\`DELETE ${url}/all\`

Update and delete answer \`404\` (\`Column not found\`) when the column is not in the header row, and \`409\` when the columns moved during the request. Nothing is changed then. An empty cell never matches, not even \`null\` or \`undefined\`.

## Special Values

| Value | Description | Example Output |
|-------|-------------|----------------|
| \`INCREMENT\` | Auto-increment based on max value in column | \`42\` |
| \`TIMESTAMP\` | Unix timestamp (seconds) | \`1703683200\` |
| \`DATETIME\` | Formatted datetime | \`2024-12-27 15:30:00\` |

## Auto Column Creation

New fields in a create or update request are added to the header row automatically.

### Timezone Management

Set \`tz_offset\` for \`DATETIME\` values (default: \`${tzOffset}\`).

\`POST ${url}?tz_offset=7\`

## Metadata Endpoints

- \`GET ${url}/count\`: Count rows
- \`GET ${url}/sheets\`: List sheets
- \`GET ${url}/cells/A1,B2\`: Get specific cells

## Authentication and permissions

Use the registered API key in the \`X-Private-Api-Key\` header or \`Authorization: Bearer YOUR_KEY\`. Headers are recommended because URLs may be logged.

The API owner controls read, search, create, update, and delete permissions. Public read is available only when enabled by the API owner; mutations always require a key.
`

  return { title, sheets, markdown }
}

function tableCell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replaceAll('|', '\\|')
}
