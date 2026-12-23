import React, { useContext, useEffect, useMemo } from "react"
import { Route, Switch, useLocation } from "react-router"
import { Redirect, useRouteMatch } from "react-router-dom"

import { CreatorContext, StepInfo } from "modules/creator/state"
import { Summary, DaoSettings, Governance, Review } from "modules/creator/steps"

import { ProtectedRoute } from "modules/creator/components/ProtectedRoute"
import { Quorum } from "./Quorum"
import AnalyticsService from "services/services/analytics"
import { Template } from "./Template"
import { GuardianCouncil } from "./GuardianCouncil"

export const STEPS: StepInfo[] = [
  { title: "DAO Template", index: 0, path: "template" },
  { title: "DAO Basics", index: 1, path: "dao" },
  { title: "Guardian Council", index: 2, path: "council" },
  { title: "Proposals & Voting", index: 3, path: "voting" },
  { title: "Quorum", index: 4, path: "quorum" },
  { title: "Review Information", index: 5, path: "summary" }
]

export const urlToStepMap: Record<string, number> = {
  template: 0,
  dao: 1,
  council: 2,
  voting: 3,
  quorum: 4,
  summary: 5,
  review: 6
}

// The council step only shows when the DAO gets a guardian council.
export const useSteps = (): StepInfo[] => {
  const { state } = useContext(CreatorContext)
  const mode = state.data.orgSettings.guardianMode || "council"
  return useMemo(() => STEPS.filter(s => s.path !== "council" || mode === "council"), [mode])
}

const AnalyticsWrappedStep: React.FC<{ name: string; index: number }> = ({ name, index, children }) => {
  useEffect(() => {
    AnalyticsService.track("Visited Creator Step", {
      stepName: name,
      stepIndex: index
    })
  }, [index, name])

  return <>{children}</>
}

export const StepRouter: React.FC = () => {
  const match = useRouteMatch()

  return (
    <ProtectedRoute>
      <Switch>
        <Route path={`${match.url}/template`}>
          <AnalyticsWrappedStep name="Select Template" index={0}>
            <Template />
          </AnalyticsWrappedStep>
        </Route>
        <Route path={`${match.url}/dao`}>
          <AnalyticsWrappedStep name="DAO Settings" index={1}>
            <DaoSettings />
          </AnalyticsWrappedStep>
        </Route>
        <Route path={`${match.url}/council`}>
          <AnalyticsWrappedStep name="Guardian Council" index={2}>
            <GuardianCouncil />
          </AnalyticsWrappedStep>
        </Route>
        <Route path={`${match.url}/voting`}>
          <AnalyticsWrappedStep name="Governance" index={2}>
            <Governance />
          </AnalyticsWrappedStep>
        </Route>
        <Route path={`${match.url}/quorum`}>
          <AnalyticsWrappedStep name="Quorum" index={3}>
            <Quorum />
          </AnalyticsWrappedStep>
        </Route>
        <Route path={`${match.url}/summary`}>
          <AnalyticsWrappedStep name="Summary" index={4}>
            <Summary />
          </AnalyticsWrappedStep>
        </Route>
        <Route path={`${match.url}/review`}>
          <AnalyticsWrappedStep name="Deployment" index={5}>
            <Review />
          </AnalyticsWrappedStep>
        </Route>
        <Redirect to={`${match.url}/template`} />
      </Switch>
    </ProtectedRoute>
  )
}

type CreatorRouteNames = keyof typeof urlToStepMap

// Position of the current page among the steps shown; the deployment page comes after the last one.
export const useStepNumber = (): number => {
  const { pathname } = useLocation()
  const steps = useSteps()

  return useMemo(() => {
    const extracted: CreatorRouteNames = pathname.endsWith("/")
      ? pathname.split("/").slice(-2)[0]
      : pathname.split("/").slice(-1)[0]

    if (extracted === "review") {
      return steps.length
    }
    return steps.findIndex(s => s.path === extracted)
  }, [pathname, steps])
}

export { Summary } from "modules/creator/steps/Summary"
export { Template } from "modules/creator/steps/Template"
export { DaoSettings } from "modules/creator/steps/DaoSettings"
export { Governance } from "modules/creator/steps/Governance"
export { Review } from "modules/creator/steps/Review"
