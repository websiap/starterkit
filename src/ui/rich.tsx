/** @jsxImportSource react */
import { createElement, Fragment, type ReactNode } from 'react'
import { parts } from '@/locale'

/** `t` for a sentence with elements in it: `rich('Ketik {name} untuk konfirmasi', { name: <strong>{name}</strong> })`. */
export const rich = (key: string, vars: Record<string, ReactNode>) => createElement(Fragment, null, ...parts<ReactNode>(key, vars))
