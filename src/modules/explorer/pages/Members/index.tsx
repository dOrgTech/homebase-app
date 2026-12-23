import React, { useEffect, useMemo, useState } from "react"
import { CircularProgress, Grid, styled, Typography, useMediaQuery, useTheme } from "@mui/material"
import numbro from "numbro"
import ReactPaginate from "react-paginate"
import { Blockie } from "modules/common/Blockie"
import { toShortAddress } from "services/contracts/utils"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { DAOMember, useDAOMembers } from "services/services/dao/hooks/useDAOMembers"
import { SearchInput } from "../DAOList/components/Searchbar"
import { CopyButton } from "../../components/CopyButton"
import { EmptyState } from "../../components/EmptyState"
import { useDAOID } from "../DAO/router"

const PER_PAGE = 8

const CardContainer = styled(Grid)(({ theme }) => ({
  background: theme.palette.primary.main,
  padding: "40px 48px",
  borderRadius: 8,
  [theme.breakpoints.down("sm")]: {
    padding: "28px 24px"
  }
}))

const Value = styled(Typography)({
  marginTop: 8,
  fontWeight: 300,
  gap: 6,
  display: "flex",
  textTransform: "uppercase"
})

const Symbol = styled("span")({
  marginLeft: 4,
  fontWeight: 300
})

const formatConfig = {
  average: true,
  mantissa: 1,
  thousandSeparated: true,
  trimMantissa: true
}

// Dust balances would round to 0, which reads as holding nothing.
const format = (value: { toString: () => string }) => {
  const n = Number(value.toString())
  return n > 0 && n < 0.1 ? "<0.1" : numbro(n).format(formatConfig)
}

const MemberCard: React.FC<{ member: DAOMember; symbol: string; compact: boolean }> = ({ member, symbol, compact }) => {
  const fields = [
    { label: "Total Votes", value: format(member.votes) },
    { label: "Proposals Voted", value: format(member.proposalsVoted) },
    { label: "Available Staked", value: format(member.availableStaked), symbol },
    { label: "Total Staked", value: format(member.totalStaked), symbol },
    { label: "In Wallet", value: format(member.inWallet), symbol }
  ]
  return (
    <CardContainer container direction="row" style={{ gap: 24 }}>
      <Grid item container direction="row" alignItems="center" xs={12} style={{ gap: 8 }}>
        <Blockie address={member.address} size={24} />
        <Typography style={{ fontWeight: 300 }} color="textPrimary" variant="body2">
          {compact ? toShortAddress(member.address) : member.address}
        </Typography>
        <CopyButton text={member.address} />
      </Grid>
      <Grid
        item
        container
        direction="row"
        xs={12}
        justifyContent="space-between"
        style={compact ? { rowGap: 20 } : undefined}
      >
        {fields.map(f => (
          <Grid item xs={compact ? 6 : undefined} key={f.label}>
            <Typography color="textPrimary" variant="body2" style={{ fontWeight: 500 }}>
              {f.label}
            </Typography>
            <Value variant="body2" color="secondary">
              {f.value}
              {f.symbol ? <Symbol>{f.symbol}</Symbol> : null}
            </Value>
          </Grid>
        ))}
      </Grid>
    </CardContainer>
  )
}

export const Members: React.FC = () => {
  const daoId = useDAOID()
  const { data: dao } = useDAO(daoId)
  const theme = useTheme()
  const compact = useMediaQuery(theme.breakpoints.down(820))
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(0)
  const query = search.trim().toLowerCase()

  const { members, total, complete, error } = useDAOMembers(daoId, {
    needed: (page + 1) * PER_PAGE,
    all: !!query
  })

  const shown = useMemo(
    () => (query ? (members || []).filter(m => m.address.toLowerCase().includes(query)) : members || []),
    [members, query]
  )
  const count = query ? shown.length : (total ?? shown.length)
  const pageCount = Math.ceil(count / PER_PAGE)
  const rows = shown.slice(page * PER_PAGE, (page + 1) * PER_PAGE)

  useEffect(() => setPage(0), [query])

  const symbol = dao?.data.token.symbol?.toUpperCase() || ""
  const countLabel = query
    ? `${count} found${complete ? "" : ", searching..."}`
    : `${numbro(count).format({ thousandSeparated: true })} Members`

  return (
    <Grid container direction="column" style={{ gap: 32 }}>
      <Grid item container direction="row" justifyContent="space-between" alignItems="center" style={{ gap: 16 }}>
        <Grid item xs={12} sm={6}>
          <SearchInput search={setSearch} defaultValue="" placeholder="Find member by address..." />
        </Grid>
        <Grid item>
          {members ? (
            <Typography color="textPrimary" variant="body2" style={{ lineHeight: 1.5 }}>
              {countLabel}
            </Typography>
          ) : null}
        </Grid>
      </Grid>

      {error ? (
        <Typography color="error" variant="body2" style={{ lineHeight: 1.5 }}>
          Failed to load the token holders: {error.message}
        </Typography>
      ) : !members || (rows.length === 0 && !complete) ? (
        <Grid container justifyContent="center" style={{ minHeight: 200 }} alignItems="center">
          <CircularProgress color="secondary" />
        </Grid>
      ) : rows.length === 0 ? (
        <EmptyState message={query ? "No members match this address" : "No members yet"} small={!!query} />
      ) : (
        <Grid container direction="column" style={{ gap: 32 }}>
          {rows.map(m => (
            <MemberCard key={m.address} member={m} symbol={symbol} compact={compact} />
          ))}
        </Grid>
      )}

      {pageCount > 1 ? (
        <Grid container direction="row" justifyContent="flex-end">
          <ReactPaginate
            previousLabel={"<"}
            breakLabel="..."
            nextLabel=">"
            onPageChange={({ selected }) => setPage(selected)}
            pageRangeDisplayed={2}
            pageCount={pageCount}
            renderOnZeroPageCount={null}
            containerClassName={"pagination"}
            activeClassName={"active"}
            forcePage={Math.min(page, pageCount - 1)}
            nextClassName="nextButton"
            previousClassName="nextButton"
          />
        </Grid>
      ) : null}
    </Grid>
  )
}
