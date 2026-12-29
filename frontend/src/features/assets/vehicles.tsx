import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { DateField, PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Panel } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { chosenDay, optionalAmount, optionalDay, optionalPick, optionalText, optionalWhole, requiredText, toNumber, wholeNumber } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day, money, number } from '@kore/ui/utils/format';
import { None } from '@/components/shared/cells';
import { RecordView } from '@/components/shared/record-view';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull, today } from '@/lib/values';
import { employeeSource, recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { type Vehicle, VEHICLE_LOGS } from './types';

const soon = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
/** Red when it has run out, amber in the last month. */
export function Until({ on }: { on: string | null }) {
  if (!on) return <None>Not set</None>;
  return <span className={on < today() ? 'font-medium text-danger' : on <= soon() ? 'font-medium text-warning' : ''}>{on < today() ? `Ran out ${day(on)}` : day(on)}</span>;
}

const schema = z.object({ name: requiredText(80), plate: requiredText(20), kind: optionalText(40), driver: optionalPick, asset: optionalPick, odometer: wholeNumber(0, 5_000_000), licenceUntil: optionalDay, insuranceUntil: optionalDay, roadworthyUntil: optionalDay });
function VehicleForm({ record: v, open, onClose, onSaved }: FormProps<Vehicle>) {
  const assets = useCan()('assets.view');
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: v?.name ?? '', plate: v?.plate ?? '', kind: v?.kind ?? '', driver: optionOf(v?.driver), asset: v?.asset ? { id: v.asset.id, name: v.asset.tag } : null, odometer: String(v?.odometer ?? 0), licenceUntil: v?.licenceUntil ?? '', insuranceUntil: v?.insuranceUntil ?? '', roadworthyUntil: v?.roadworthyUntil ?? '' } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={v ? 'Edit vehicle' : 'Add a vehicle'} saveLabel="Save vehicle" success="Vehicle saved" fieldNames={{ driverId: 'driver', assetId: 'asset' }} onSave={async (x) => { const body = { name: x.name, plate: x.plate, kind: textOrNull(x.kind), driverId: idOf(x.driver), assetId: idOf(x.asset), odometer: Number(x.odometer), licenceUntil: x.licenceUntil || null, insuranceUntil: x.insuranceUntil || null, roadworthyUntil: x.roadworthyUntil || null }; await (v ? api.patch(`/vehicles/${v.id}`, body) : api.post('/vehicles', body)); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" placeholder="Toyota Hiace" required className="half" />
      <TextField control={form.control} name="plate" label="Plate number" required className="half" />
      <TextField control={form.control} name="kind" label="Kind" placeholder="Van" className="half" />
      <TextField control={form.control} name="odometer" label="Distance so far (km)" inputMode="numeric" required className="half" />
      <PickerField control={form.control} name="driver" label="Usual driver" source={employeeSource} noneLabel="Nobody" className="half" />
      {assets && <PickerField control={form.control} name="asset" label="Asset record" source={recordSource('assets', { status: undefined })} noneLabel="None" className="half" />}
      <DateField control={form.control} name="licenceUntil" label="Licence until" />
      <DateField control={form.control} name="insuranceUntil" label="Insurance until" className="half" />
      <DateField control={form.control} name="roadworthyUntil" label="Roadworthy until" className="half" />
    </FormDrawer>
  );
}
const COLUMNS: Column<Vehicle>[] = [
  { id: 'name', header: 'Vehicle', sort: 'name', cell: (v) => <span className="font-medium">{v.name}<span className="block text-[13px] font-normal text-muted">{v.kind}</span></span> },
  { id: 'plate', header: 'Plate number', sort: 'plate', cell: (v) => <span className="whitespace-nowrap">{v.plate}</span> },
  { id: 'driver', header: 'Usual driver', cell: (v) => v.driver?.name ?? <None>Nobody</None> },
  { id: 'odometer', header: 'Distance', sort: 'odometer', align: 'right', cell: (v) => `${number(v.odometer)} km` },
  { id: 'licence', header: 'Licence', cell: (v) => <Until on={v.licenceUntil} /> },
  { id: 'insurance', header: 'Insurance', cell: (v) => <Until on={v.insuranceUntil} /> },
  { id: 'roadworthy', header: 'Roadworthy', cell: (v) => <Until on={v.roadworthyUntil} /> },
];
export function VehiclesPage() {
  const go = useNavigate();
  return <RecordList<Vehicle> resource="vehicles" title="Vehicles" description="Company cars and vans, their papers and what they cost to run." noun={['vehicle', 'vehicles']} columns={COLUMNS} nameOf={(v) => `${v.name}, ${v.plate}`} defaultSort="name:asc" managePermission="vehicles.manage" Form={VehicleForm} emptyBody="Add one to be reminded before its papers run out." noExport onOpen={(v) => void go(`/vehicles/${v.id}`)} />;
}

interface Log { id: string; kind: keyof typeof VEHICLE_LOGS; on: string; text: string; odometer: number | null; cost: number | null; byName: string }
const LOGS: Column<Log>[] = [{ id: 'on', header: 'Date', cell: (l) => day(l.on) }, { id: 'kind', header: 'Kind', cell: (l) => VEHICLE_LOGS[l.kind] }, { id: 'text', header: 'What', cell: (l) => l.text }, { id: 'odometer', header: 'Distance', align: 'right', cell: (l) => (l.odometer ? `${number(l.odometer)} km` : <None>Not noted</None>) }, { id: 'cost', header: 'Cost', align: 'right', cell: (l) => (l.cost ? money(l.cost) : <None />) }, { id: 'by', header: 'Added by', cell: (l) => l.byName }];
const log = z.object({ kind: z.string(), on: chosenDay, text: requiredText(500), odometer: optionalWhole(5_000_000), cost: optionalAmount });
function LogForm({ vehicle: v, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(log), defaultValues: { kind: 'FUEL', on: today(), text: '', odometer: '', cost: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Add a record for ${v.name}`} saveLabel="Save record" success="Record saved" onSave={(x) => api.post(`/vehicles/${v.id}/logs`, { kind: x.kind, on: x.on, text: x.text, odometer: toNumber(x.odometer), cost: toNumber(x.cost) }).then(refresh)}>
      <SelectField control={form.control} name="kind" label="Kind" options={labels(VEHICLE_LOGS)} className="half" />
      <DateField control={form.control} name="on" label="Date" max={today()} required className="half" />
      <TextAreaField control={form.control} name="text" label="What" placeholder="40 litres of diesel" required />
      <TextField control={form.control} name="odometer" label="Distance now (km)" hint={`${number(v.odometer)} km last time`} inputMode="numeric" className="half" />
      <TextField control={form.control} name="cost" label="Cost (₦)" inputMode="decimal" className="half" />
    </FormDrawer>
  );
}
export function VehiclePage() {
  const { id = '' } = useParams();
  const can = useCan();
  const refresh = useRefresh();
  const list = useListState('');
  const [open, setOpen] = useState<'edit' | 'log' | null>(null);
  const query = useQuery({ queryKey: ['vehicles', id], queryFn: () => api.get<Vehicle>(`/vehicles/${id}`) });
  const params = { kind: list.values.kind, page: list.page, pageSize: list.pageSize };
  const logs = useQuery({ queryKey: ['vehicles', id, 'logs', params], queryFn: () => api.get<PageOf<Log>>(`/vehicles/${id}/logs`, params), placeholderData: keepPreviousData });
  const manage = can('vehicles.manage');
  return (
    <RecordView query={query}>
      {(v) => (
        <Page title={`${v.name}, ${v.plate}`} description={v.kind ?? undefined} actions={manage && <><Button icon={<Pencil />} onClick={() => setOpen('edit')}>Edit</Button><Button variant="primary" icon={<Plus />} onClick={() => setOpen('log')}>Add record</Button></>}>
          <div className="space-y-5">
            <Panel title="About it"><DetailList items={[['Usual driver', v.driver?.name], ['Distance', `${number(v.odometer)} km`], ['Asset record', v.asset && <Link className="text-brand hover:underline" to={`/assets/${v.asset.id}`}>{v.asset.tag}</Link>], ['Licence until', <Until key="l" on={v.licenceUntil} />], ['Insurance until', <Until key="i" on={v.insuranceUntil} />], ['Roadworthy until', <Until key="r" on={v.roadworthyUntil} />]]} /></Panel>
            <DataTable name="vehicle-logs" columns={LOGS} query={logs} list={list} noun={['record', 'records']} filterKeys={['kind']} filters={<FilterSelect label="Kind" value={list.values.kind} onChange={(kind) => list.set({ kind })} options={labels(VEHICLE_LOGS)} />} empty={{ title: 'No records yet', body: 'Note trips, fuel, services and faults here.' }} />
          </div>
          {open === 'log' && <LogForm vehicle={v} onClose={() => setOpen(null)} />}
          {open === 'edit' && <VehicleForm record={v} open onClose={() => setOpen(null)} onSaved={refresh} />}
        </Page>
      )}
    </RecordView>
  );
}
