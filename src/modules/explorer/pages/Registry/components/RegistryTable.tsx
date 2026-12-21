import React, { useMemo, useState } from "react"
import {
  Button,
  Grid,
  styled,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
  useMediaQuery,
  useTheme
} from "@mui/material"
import dayjs from "dayjs"
import { RegistryItemDialog } from "modules/explorer/components/ItemDialog"
import { OverflowCell } from "./OverflowCell"
import { ContentContainer } from "modules/explorer/components/ContentContainer"
import { EmptyState } from "modules/explorer/components/EmptyState"

const localizedFormat = require("dayjs/plugin/localizedFormat")
dayjs.extend(localizedFormat)

const titles = ["Registry Items", "Value", "Last Updated"]

interface RowData {
  key: string
  value: string
  lastUpdated?: string
  onClick: () => void
}

interface Props {
  data: { row: RowData; onClickItem: (row: RowData) => void }[]
}

const MobileTableHeader = styled(Grid)({
  width: "100%",
  padding: 20,
  borderBottom: "0.3px solid #3D3D3D"
})

const MobileTableRow = styled(Grid)({
  padding: "30px",
  borderBottom: "0.3px solid #3D3D3D"
})

const OverflowItem = styled(Grid)({
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  maxWidth: 300
})

const TableContainer = styled(ContentContainer)({
  width: "100%"
})

const titleDataMatcher = (title: (typeof titles)[number], rowData: RowData) => {
  switch (title) {
    case "Registry Items":
      return rowData.key
    case "Value":
      return rowData.value
    case "Last Updated":
      return rowData.lastUpdated ? dayjs(rowData.lastUpdated).format("L") : "-"
  }
}

const MobileRegistryTable: React.FC<Props & { action?: React.ReactNode }> = ({ data, action }) => {
  return (
    <Grid container direction="column" alignItems="center">
      <MobileTableHeader item container direction="column" alignItems="center" style={{ gap: 16 }}>
        <Typography align="center" variant="h4" color="textPrimary">
          Registry
        </Typography>
        {action}
      </MobileTableHeader>
      {data.map((rowData, i) => (
        <MobileTableRow
          key={`registryMobile-${i}`}
          item
          container
          direction="column"
          alignItems="center"
          onClick={() => rowData.onClickItem(rowData.row)}
          style={{ gap: 19 }}
        >
          {titles.map((title, j) => (
            <OverflowItem item key={`registryMobileItem-${j}`}>
              <Typography variant="h6" color="secondary" align="center">
                {title === "Registry Items" ? "Key" : title}
              </Typography>
              <Typography variant="h6" color="textPrimary" align="center">
                {titleDataMatcher(title, rowData.row)}
              </Typography>
            </OverflowItem>
          ))}
          <Grid item>
            <Button
              variant="contained"
              color="secondary"
              onClick={e => {
                e.stopPropagation()
                rowData.row.onClick()
              }}
            >
              Edit
            </Button>
          </Grid>
        </MobileTableRow>
      ))}
    </Grid>
  )
}

// The panel's action sits in the header of the button column, in line with each row's Edit.
const DesktopRegistryTable: React.FC<Props & { action?: React.ReactNode }> = ({ data, action }) => {
  return (
    <Table>
      <TableHead>
        <TableRow>
          {titles.map((title, i) => (
            <TableCell key={`registrytitle-${i}`}>{title}</TableCell>
          ))}
          <TableCell align="right">{action}</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {data.map((rowData, i) => (
          <TableRow key={`registryrow-${i}`} onClick={() => rowData.onClickItem(rowData.row)}>
            <TableCell>{rowData.row.key}</TableCell>
            <OverflowCell>{rowData.row.value}</OverflowCell>
            <TableCell>{rowData.row.lastUpdated ? dayjs(rowData.row.lastUpdated).format("L") : "-"}</TableCell>
            <TableCell align="right">
              <Button
                variant="contained"
                color="secondary"
                onClick={e => {
                  e.stopPropagation()
                  rowData.row.onClick()
                }}
              >
                Edit
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

// `action` goes in the table header (under the title on phones), or above an empty registry.
export const RegistryTable: React.FC<{ data: RowData[]; action?: React.ReactNode }> = ({ data: propsData, action }) => {
  const theme = useTheme()
  const isSmall = useMediaQuery(theme.breakpoints.down("lg"))
  const [selectedItem, setSelectedItem] = useState<RowData>()
  const [open, setOpen] = useState(false)

  const onClickItem = (row: RowData) => {
    setSelectedItem(row)
    setOpen(true)
  }

  const data = useMemo(() => {
    if (!propsData) {
      return []
    }
    return propsData.map(rowData => ({
      row: rowData,
      onClickItem: onClickItem
    }))
  }, [propsData])

  return (
    <>
      <TableContainer item>
        {action && data.length === 0 && (
          <Grid container justifyContent="flex-end" style={{ padding: "40px 56px 0" }}>
            {action}
          </Grid>
        )}
        {data.length === 0 ? (
          <EmptyState message="No items in registry yet…" />
        ) : isSmall ? (
          <MobileRegistryTable data={data} action={action} />
        ) : (
          <DesktopRegistryTable data={data} action={action} />
        )}
      </TableContainer>

      <RegistryItemDialog
        item={selectedItem || { key: "", value: "" }}
        open={open}
        handleClose={() => setOpen(false)}
      />
    </>
  )
}
