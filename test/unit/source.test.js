import { test } from 'node:test'
import * as api from '../../src/source.js'
import { sourceSuite } from '../cases/source.cases.js'

sourceSuite(api, test)
