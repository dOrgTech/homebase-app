import React, { createContext, useEffect, useReducer } from "react"
import { createTezos, createWallet, getTezosNetwork, otherWalletNetwork } from "./utils"
import { INITIAL_STATE, reducer, TezosState } from "./reducer"
import { TezosAction, TezosActionType } from "./actions"

interface TezosProvider {
  state: TezosState
  dispatch: React.Dispatch<TezosAction>
}

export const TezosContext = createContext<TezosProvider>({
  state: INITIAL_STATE,
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  dispatch: () => {}
})

const getSavedState = async (): Promise<TezosState> => {
  try {
    const network = getTezosNetwork()
    const tezos = createTezos(network)
    const wallet = await createWallet(network)
    const activeAccount = await wallet.client.getActiveAccount()

    if (!activeAccount?.address) {
      throw new Error("No wallet address found")
    }

    // Approved for another network before the app switched: it has to be connected again.
    if (otherWalletNetwork(activeAccount, network)) {
      throw new Error("The saved wallet belongs to another network")
    }

    tezos.setProvider({ wallet })

    return {
      network,
      tezos,
      wallet,
      account: activeAccount.address
    }
  } catch (error) {
    return INITIAL_STATE
  }
}

export const TezosProvider: React.FC = ({ children }) => {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE)

  // Network registration is now handled by PostHog identify in useTezos hook

  useEffect(() => {
    getSavedState().then(tezosState => {
      dispatch({
        type: TezosActionType.UPDATE_TEZOS,
        payload: tezosState
      })
    })
  }, [])

  return <TezosContext.Provider value={{ state, dispatch }}>{children}</TezosContext.Provider>
}
