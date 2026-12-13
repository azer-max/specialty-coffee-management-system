import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api.js'

export function useApi(path) {
  const [state, setState] = useState({ loading: Boolean(path), error: '', data: null })
  const reload = useCallback(async () => {
    if (!path) {
      setState({ loading: false, error: '', data: null })
      return
    }
    setState((current) => ({ ...current, loading: true, error: '' }))
    try {
      const data = await api(path)
      setState({ loading: false, error: '', data })
    } catch (error) {
      setState({ loading: false, error: error.message, data: null })
    }
  }, [path])
  useEffect(() => {
    reload()
  }, [reload])
  return { ...state, reload }
}
