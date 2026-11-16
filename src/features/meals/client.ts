import { defineClient } from '@/ui/pages'
import MealLayout from './app/Layout'

// /app is the meal helper itself, not pages in the starter's sidebar layout. Its look: src/project/head.tsx.
export default defineClient({ layout: { app: MealLayout } })
