import { styled, useTheme } from "@mui/material"
import { NotFound } from "modules/explorer/components/NotFound"
import { NotIndexed } from "modules/explorer/components/NotIndexed"
import { DAOOverview } from "modules/explorer/pages/DAO/index"
import { User } from "modules/explorer/pages/User"
import React, { useContext, useEffect, useState } from "react"
import { useHistory } from "react-router"
import { Redirect, Route, RouteProps, Switch, useLocation, useParams, useRouteMatch } from "react-router-dom"
import { Network } from "services/beacon"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { Navbar } from "../../components/Toolbar"
import { Config } from "../Config"
import { ProposalDetails } from "../ProposalDetails"
import { Proposals } from "../Proposals"
import { Registry } from "../Registry"
import { Settings } from "../Settings"
import { Members } from "../Members"

const PageLayout = styled("div")(({ theme }) => ({
  background: theme.palette.primary.dark,
  width: "1000px",
  margin: "42px auto 0px auto",

  ["@media (max-width: 1425px)"]: {},

  ["@media (max-width:1335px)"]: {},

  ["@media (max-width:1167px)"]: {
    width: "86vw"
  },

  ["@media (max-width:1030px)"]: {},

  ["@media (max-width:960px)"]: {
    marginTop: 0
  }
}))

enum DAOState {
  NOT_FOUND = 0,
  NOT_INDEXED = 1,
  FOUND = 2
}

const DAORouteContent: React.FC = ({ children }) => {
  const daoId = useDAOID()
  const { tezos, network, changeNetwork } = useTezos()
  const { data, error } = useDAO(daoId)
  const [state, setState] = useState<DAOState>(DAOState.FOUND)
  const history = useHistory()

  useEffect(() => {
    ;(async () => {
      if (!data && !!error) {
        try {
          await tezos.contract.at(daoId)
          setState(DAOState.NOT_INDEXED)
        } catch (e) {
          setState(DAOState.NOT_FOUND)
        }
      }
    })()
  }, [data, error, daoId, tezos.contract])

  useEffect(() => {
    if (history && data && data.data.network.toLowerCase() !== network.toLowerCase()) {
      changeNetwork(data.data.network.toLowerCase() as Network)
    }
  }, [data, history, network, changeNetwork])

  return (
    <>
      {state === DAOState.NOT_FOUND ? (
        <NotFound />
      ) : state === DAOState.NOT_INDEXED ? (
        <NotIndexed address={daoId} />
      ) : (
        children
      )}
    </>
  )
}

const DAORoute: React.FC<RouteProps> = ({ children, ...props }) => {
  return (
    <Route {...props}>
      <DAORouteContent>{children}</DAORouteContent>
    </Route>
  )
}

const DAOContext = React.createContext("")

export const DAOProvider: React.FC<{ daoId: string }> = ({ daoId, children }) => {
  return <DAOContext.Provider value={daoId}>{children}</DAOContext.Provider>
}

export const useDAOID = () => {
  return useContext(DAOContext)
}

export const DAORouter = (): JSX.Element => {
  const match = useRouteMatch()
  const { search } = useLocation()
  const { id: daoId } = useParams<{ id: string }>()

  return (
    <DAOProvider daoId={daoId}>
      <Navbar />
      <PageLayout>
        <Switch>
          <DAORoute path={`${match.url}/proposal/:proposalId`}>
            <ProposalDetails />
          </DAORoute>
          <DAORoute path={`${match.url}/proposals`}>
            <Proposals />
          </DAORoute>
          {/* The treasury lives on the Home tab now; keep old links working. */}
          <Redirect from={`${match.url}/treasury`} to={`${match.url}/overview`} />
          <DAORoute path={`${match.url}/registry`}>
            <Registry />
          </DAORoute>
          {/* The guardian lives in a tab of the settings page; keep old links working. */}
          <Redirect from={`${match.url}/guardian`} to={`${match.url}/settings/guardian`} />
          <DAORoute path={`${match.url}/user`}>
            <User />
          </DAORoute>
          <DAORoute path={`${match.url}/members`}>
            <Members />
          </DAORoute>
          <DAORoute path={`${match.url}/settings`}>
            <Settings />
          </DAORoute>
          <DAORoute path={`${match.url}/config`}>
            <Config />
          </DAORoute>
          <DAORoute path={`${match.url}/overview`}>
            <DAOOverview />
          </DAORoute>
          {/* Keep the query string: the email-alert links land on /explorer/dao/:id?alerts=... */}
          <Redirect from={`${match.url}`} to={{ pathname: `${match.url}/overview`, search }} />
        </Switch>
      </PageLayout>
    </DAOProvider>
  )
}
