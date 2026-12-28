import {
  File,
  FileArchive,
  FileCode,
  FileCog,
  FileImage,
  FileJson,
  FileKey,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  type LucideIcon
} from 'lucide-react'

const BY_EXTENSION: [LucideIcon, string[]][] = [
  [FileKey, ['pem', 'key', 'p12', 'pfx', 'crt', 'cer', 'keystore', 'jks', 'env']],
  [FileJson, ['json', 'jsonc', 'json5']],
  [FileCog, ['yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'lock', 'xml', 'plist']],
  [FileTerminal, ['sh', 'bash', 'zsh', 'fish', 'bat', 'cmd', 'ps1']],
  [FileImage, ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'icns', 'bmp', 'tiff']],
  [FileSpreadsheet, ['csv', 'tsv', 'xls', 'xlsx', 'ods', 'parquet', 'sqlite', 'db']],
  [FileArchive, ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg', 'jar']],
  [FileText, ['md', 'mdx', 'txt', 'rst', 'pdf', 'doc', 'docx', 'log']],
  [
    FileCode,
    ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c']
  ],
  [FileCode, ['h', 'cpp', 'hpp', 'cs', 'php', 'dart', 'lua', 'sql', 'html', 'css', 'scss', 'vue']]
]

/** The icon of a file, by what its name says it holds. */
export function fileIcon(name: string): LucideIcon {
  const lower = name.toLowerCase()
  // A file of settings for one environment, such as ".env" and ".env.local".
  if (lower === '.env' || lower.startsWith('.env.')) return FileKey
  const extension = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : ''
  return BY_EXTENSION.find(([, extensions]) => extensions.includes(extension))?.[0] ?? File
}
