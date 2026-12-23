import React, { useEffect, useMemo, useState } from "react"
import { Grid, styled, Typography, useMediaQuery, useTheme } from "@mui/material"
import { ProposalFormContainer, ProposalFormDefaultValues } from "modules/explorer/components/ProposalForm"
import { DAOHolding } from "services/bakingBad/tokenBalances"
import { useDAOHoldings } from "services/contracts/baseDAO/hooks/useDAOHoldings"
import { useTezosBalance } from "services/contracts/baseDAO/hooks/useTezosBalance"
import { useDAOID } from "../../DAO/router"
import BigNumber from "bignumber.js"
import { useIsProposalButtonDisabled } from "../../../../../services/contracts/baseDAO/hooks/useCycleInfo"
import { SmallButton } from "../../../../common/SmallButton"
import { toShortAddress } from "services/contracts/utils"
import { CopyButton } from "modules/common/CopyButton"
import ReactPaginate from "react-paginate"
import "../../DAOList/styles.css"
import FilterAltIcon from "@mui/icons-material/FilterAlt"
import { SearchInput } from "../../DAOList/components/Searchbar"
import { TokensFilters } from ".."
import { FilterTokenDialog } from "modules/explorer/components/FiltersTokensDialog"
import { EmptyState } from "modules/explorer/components/EmptyState"

const FiltersContainer = styled(Grid)({
  cursor: "pointer"
})

const HeaderText = styled(Typography)({
  fontSize: 13,
  fontWeight: 500,
  letterSpacing: 0.5,
  textTransform: "uppercase",
  opacity: 0.6
})

const TokenRow = styled(Grid)(({ theme }) => ({
  background: theme.palette.primary.main,
  borderRadius: 8,
  padding: "16px 24px",
  [theme.breakpoints.down("sm")]: {
    padding: "16px"
  }
}))

const Symbol = styled(Typography)(({ theme }) => ({
  color: theme.palette.secondary.main,
  fontSize: 18,
  fontWeight: 500
}))

const Muted = styled(Typography)({
  fontSize: 14,
  fontWeight: 300,
  opacity: 0.7
})

const Balance = styled(Typography)({
  fontSize: 18,
  fontWeight: 300
})

interface RowData {
  symbol: string
  name: string
  address: string
  amount: string
}

// Whole amounts to 6 decimals; below 1, four significant digits so dust does not read as 0.
const formatBalance = (balance: BigNumber) =>
  balance.gte(1) || balance.isZero()
    ? balance.dp(6, BigNumber.ROUND_DOWN).toFormat()
    : balance.precision(4, BigNumber.ROUND_DOWN).toFormat()

const createData = (daoHolding: DAOHolding): RowData => {
  return {
    symbol: daoHolding.token.symbol,
    name: daoHolding.token.name,
    address: daoHolding.token.contract,
    amount: formatBalance(daoHolding.balance)
  }
}

const ROWS_PER_PAGE = 10

interface TableProps {
  rows: RowData[]
  openXTZTransferModal: () => void
  openTokenTransferModal: (tokenAddress: string) => void
  shouldDisable: boolean
  filtered: boolean
}

const BalancesList: React.FC<TableProps> = ({
  rows,
  openTokenTransferModal,
  openXTZTransferModal,
  shouldDisable,
  filtered
}) => {
  const theme = useTheme()
  const isPhone = useMediaQuery(theme.breakpoints.down("sm"))
  const [currentPage, setCurrentPage] = useState(0)

  useEffect(() => setCurrentPage(0), [rows.length])

  const pageCount = Math.ceil(rows.length / ROWS_PER_PAGE)
  const pageRows = rows.slice(currentPage * ROWS_PER_PAGE, (currentPage + 1) * ROWS_PER_PAGE)

  if (rows.length === 0) {
    return <EmptyState message={filtered ? "No tokens match the applied filters" : "No tokens here yet"} small />
  }

  const transferButton = (row: RowData) => (
    <SmallButton
      variant="contained"
      color="secondary"
      onClick={() => (row.symbol === "XTZ" ? openXTZTransferModal() : openTokenTransferModal(row.address))}
      disabled={shouldDisable}
    >
      Transfer
    </SmallButton>
  )

  const contract = (row: RowData) =>
    row.symbol === "XTZ" ? (
      <Muted color="textPrimary">Native tez</Muted>
    ) : (
      <Grid container alignItems="center" wrap="nowrap" style={{ width: "auto" }}>
        <Muted color="textPrimary">{toShortAddress(row.address)}</Muted>
        <CopyButton text={row.address} style={{ height: 15 }} />
      </Grid>
    )

  return (
    <Grid container direction="column" style={{ gap: 8 }}>
      {isPhone ? null : (
        <Grid container style={{ padding: "0 24px 4px" }} alignItems="center">
          <Grid item xs={4}>
            <HeaderText color="textPrimary">Token</HeaderText>
          </Grid>
          <Grid item xs={3}>
            <HeaderText color="textPrimary">Contract</HeaderText>
          </Grid>
          <Grid item xs={3} style={{ textAlign: "right" }}>
            <HeaderText color="textPrimary">Balance</HeaderText>
          </Grid>
          <Grid item xs={2} />
        </Grid>
      )}
      {pageRows.map(row =>
        isPhone ? (
          <TokenRow key={row.symbol + row.address} container direction="column" style={{ gap: 8 }}>
            <Grid container justifyContent="space-between" alignItems="flex-start" wrap="nowrap" style={{ gap: 12 }}>
              <div>
                <Symbol>{row.symbol}</Symbol>
                {row.name && row.name !== row.symbol ? <Muted color="textPrimary">{row.name}</Muted> : null}
              </div>
              <Balance color="textPrimary">{row.amount}</Balance>
            </Grid>
            <Grid container justifyContent="space-between" alignItems="center" wrap="nowrap" style={{ gap: 12 }}>
              {contract(row)}
              {transferButton(row)}
            </Grid>
          </TokenRow>
        ) : (
          <TokenRow key={row.symbol + row.address} container alignItems="center">
            <Grid item xs={4}>
              <Symbol>{row.symbol}</Symbol>
              {row.name && row.name !== row.symbol ? <Muted color="textPrimary">{row.name}</Muted> : null}
            </Grid>
            <Grid item xs={3}>
              {contract(row)}
            </Grid>
            <Grid item xs={3} style={{ textAlign: "right" }}>
              <Balance color="textPrimary">{row.amount}</Balance>
            </Grid>
            <Grid item xs={2} style={{ textAlign: "right" }}>
              {transferButton(row)}
            </Grid>
          </TokenRow>
        )
      )}
      {pageCount > 1 ? (
        <Grid container direction="row" justifyContent="flex-end" style={{ marginTop: 16 }}>
          <ReactPaginate
            previousLabel={"<"}
            breakLabel="..."
            nextLabel=">"
            onPageChange={({ selected }) => setCurrentPage(selected)}
            pageRangeDisplayed={2}
            pageCount={pageCount}
            renderOnZeroPageCount={null}
            containerClassName={"pagination"}
            activeClassName={"active"}
            forcePage={currentPage}
            nextClassName="nextButton"
            previousClassName="nextButton"
          />
        </Grid>
      ) : null}
    </Grid>
  )
}

export const BalancesTable: React.FC = () => {
  const theme = useTheme()
  const isSmall = useMediaQuery(theme.breakpoints.down("lg"))
  const daoId = useDAOID()
  const shouldDisable = useIsProposalButtonDisabled(daoId)
  const { tokenHoldings } = useDAOHoldings(daoId)
  const { data: tezosBalance } = useTezosBalance(daoId)
  const [openTransfer, setOpenTransfer] = useState(false)
  const [defaultValues, setDefaultValues] = useState<ProposalFormDefaultValues>()
  const [openFiltersDialog, setOpenFiltersDialog] = useState(false)
  const [searchText, setSearchText] = useState("")
  const [filters, setFilters] = useState<TokensFilters>()

  const filterByName = (text: string) => {
    setSearchText(text.trim())
  }

  const onCloseTransfer = () => {
    setOpenTransfer(false)
    setDefaultValues(undefined)
  }

  const onOpenXTZTransferModal = () => {
    setDefaultValues({
      transferForm: {
        isBatch: false,
        transfers: [
          {
            recipient: "",
            amount: 1,
            asset: {
              symbol: "XTZ"
            }
          }
        ]
      }
    })

    setOpenTransfer(true)
  }

  const onOpenTokenTransferModal = (tokenAddress: string) => {
    const selectedToken = tokenHoldings.find(
      holding => holding.token.contract.toLowerCase() === tokenAddress.toLowerCase()
    ) as DAOHolding

    setDefaultValues({
      transferForm: {
        transfers: [
          {
            recipient: "",
            amount: 1,
            asset: selectedToken.token
          }
        ]
      }
    })

    setOpenTransfer(true)
  }

  const handleFilters = (filters: TokensFilters) => {
    setFilters(filters)
  }

  const handleCloseFiltersModal = () => {
    setOpenFiltersDialog(false)
  }

  const rows = useMemo(() => {
    const handleFilterData = (holdings: DAOHolding[]) => {
      let data = holdings.slice()
      if (filters?.token && filters.token !== "") {
        data = holdings.filter(trx => trx.token?.symbol.toLowerCase() === filters.token?.toLocaleLowerCase())
      }
      if (filters?.balanceMin && filters.balanceMin !== "") {
        data = holdings.filter(trx => trx.balance.isGreaterThanOrEqualTo(filters.balanceMin!))
      }
      if (filters?.balanceMax && filters.balanceMax !== "") {
        data = holdings.filter(trx => trx.balance.isLessThanOrEqualTo(filters.balanceMax!))
      }
      return data
    }

    if (!tokenHoldings) {
      return []
    }
    // TzKT keeps listing tokens the DAO once held; an empty balance is not part of the treasury.
    let holdings = tokenHoldings.filter(holding => holding.balance.gt(0))
    const xtz: DAOHolding = {
      token: {
        symbol: "XTZ",
        id: "XTZ",
        contract: "",
        token_id: 0,
        name: "",
        decimals: 6,
        network: "mainnet",
        supply: tezosBalance || new BigNumber(0),
        standard: ""
      },
      balance: tezosBalance || new BigNumber(0)
    }
    holdings.unshift(xtz)

    if (filters) {
      holdings = handleFilterData(holdings)
    }

    if (searchText) {
      holdings = holdings.filter(
        holding =>
          holding.token &&
          [holding.token.name, holding.token.symbol].some(t => t?.toLowerCase().includes(searchText.toLowerCase()))
      )
    }

    return holdings.map(createData)
  }, [tokenHoldings, searchText, filters, tezosBalance])

  return (
    <>
      <Grid item>
        <Grid container style={{ marginBottom: 32 }} direction="row" justifyContent="space-between">
          <Grid item xs={isSmall ? 6 : 4}>
            <SearchInput search={filterByName} />
          </Grid>
          <FiltersContainer
            onClick={() => setOpenFiltersDialog(true)}
            xs={isSmall ? 6 : 2}
            item
            container
            direction="row"
            alignItems="center"
            justifyContent="flex-end"
          >
            <FilterAltIcon style={{ color: theme.palette.secondary.main, marginRight: 6 }} fontSize="small" />
            <Typography color="secondary">Filter & Sort</Typography>
          </FiltersContainer>
        </Grid>
        <BalancesList
          rows={rows}
          openTokenTransferModal={onOpenTokenTransferModal}
          openXTZTransferModal={onOpenXTZTransferModal}
          shouldDisable={shouldDisable}
          filtered={!!searchText || !!filters}
        />
      </Grid>

      <ProposalFormContainer
        open={openTransfer}
        handleClose={onCloseTransfer}
        defaultValues={defaultValues}
        defaultTab={0}
      />
      <FilterTokenDialog
        currentFilters={filters}
        saveFilters={handleFilters}
        open={openFiltersDialog}
        handleClose={handleCloseFiltersModal}
      />
    </>
  )
}
