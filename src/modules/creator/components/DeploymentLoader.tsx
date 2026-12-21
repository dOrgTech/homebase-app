import {
  Box,
  Grid,
  LinearProgress,
  Step,
  StepConnector,
  StepLabel,
  Stepper,
  styled,
  Theme,
  Typography,
  useTheme
} from "@mui/material"
import withStyles from "@mui/styles/withStyles"
import React, { useEffect, useState } from "react"
import { SuspenseDots } from "./SuspenseDots"
import ProgressBar from "react-customizable-progressbar"

const WaitingText = styled(Typography)({
  marginTop: 46,
  textAlign: "center",
  justifyContent: "center",
  marginBottom: 20,
  maxWidth: 650
})

const StyledContainer = styled(Box)({
  width: "100%",
  minWidth: 650,
  ["@media (max-width:1167px)"]: {
    minWidth: "auto"
  }
})

interface Props {
  states: { activeText: string; completedText: string }[]
  activeStep: number | undefined
  error: Error | null
}

export const DeploymentLoader: React.FC<Props> = ({ states, activeStep, error }) => {
  const errorMessage = "Something went wrong, please try again later."
  const [focusedState, setFocusedState] = useState(0)
  const isFinished = activeStep === states.length
  const isStarted = Number.isInteger(activeStep)
  const showActiveText = isStarted && !isFinished && activeStep === focusedState
  const showCompletedText = isStarted && focusedState < (activeStep as number)
  // Share of the steps done, so the bar is full exactly when deployment ends.
  const progress = isFinished ? 100 : isStarted ? Math.round(((activeStep as number) / states.length) * 100) : 0
  const theme = useTheme()

  useEffect(() => {
    if (activeStep) {
      if (isFinished) {
        setFocusedState(states.length - 1)
      } else {
        setFocusedState(activeStep)
      }
    }
  }, [activeStep, isFinished, states.length])

  return (
    <StyledContainer>
      <Grid container justifyContent="flex-start">
        <Grid item>
          <WaitingText variant="subtitle1" color="textSecondary">
            {showActiveText
              ? error
                ? errorMessage
                : states[focusedState].activeText
              : showCompletedText
                ? states[focusedState].completedText
                : ""}
            {showActiveText && !error && <SuspenseDots />}
          </WaitingText>
        </Grid>
      </Grid>

      <LinearProgress color="secondary" variant="determinate" value={progress} />
    </StyledContainer>
  )
}
